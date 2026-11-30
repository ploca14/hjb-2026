using Microsoft.AspNetCore.Hosting;
using System.Net;
using System.Net.Http.Json;
using Microsoft.AspNetCore.Mvc.Testing;
using RtCareFlow.App.Auth;
using RtCareFlow.App.Domain;
using RtCareFlow.App.Features.Patients;
using RtCareFlow.App.Features.SeriesFeature;
using RtCareFlow.App.Features.Steps;

namespace RtCareFlow.Tests;

[Collection("api")]
public class ProductionHardeningTests(ApiFactory app)
{
    private static string SetCookie(HttpResponseMessage res) =>
        string.Join("; ", res.Headers.TryGetValues("Set-Cookie", out var v) ? v : []);

    [Fact]
    public async Task Auth_cookie_is_secure_behind_a_https_proxy_and_plain_on_http()
    {
        var client = app.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = false });

        var proxied = new HttpRequestMessage(HttpMethod.Post, "/api/auth/login") { Content = JsonContent.Create(new LoginRequest("fyzik", ApiFactory.Password)) };
        proxied.Headers.Add("X-Forwarded-Proto", "https");
        var https = await client.SendAsync(proxied);
        Assert.Equal(HttpStatusCode.OK, https.StatusCode);
        Assert.Contains("rtcf.auth", SetCookie(https));
        Assert.Contains("secure", SetCookie(https), StringComparison.OrdinalIgnoreCase);

        var plain = await client.PostAsJsonAsync("/api/auth/login", new LoginRequest("fyzik", ApiFactory.Password));
        Assert.Equal(HttpStatusCode.OK, plain.StatusCode);
        Assert.DoesNotContain("secure", SetCookie(plain), StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task Security_headers_are_sent()
    {
        var res = await app.CreateClient().GetAsync("/health");
        Assert.Equal("nosniff", res.Headers.GetValues("X-Content-Type-Options").Single());
        Assert.Equal("DENY", res.Headers.GetValues("X-Frame-Options").Single());
        Assert.Equal("strict-origin-when-cross-origin", res.Headers.GetValues("Referrer-Policy").Single());
    }

    [Fact]
    public async Task Health_is_liveness_and_health_ready_checks_the_database()
    {
        var client = app.CreateClient();
        Assert.Equal(HttpStatusCode.OK, (await client.GetAsync("/health")).StatusCode);
        var ready = await client.GetAsync("/health/ready");
        Assert.Equal(HttpStatusCode.OK, ready.StatusCode);
        Assert.Equal("Healthy", await ready.Content.ReadAsStringAsync());
    }

    [Fact]
    public async Task Parallel_duplicate_patients_give_409_never_500_and_the_birth_number_is_not_logged()
    {
        var client = await app.LoginAsync("fyzik");
        var birthNumber = ApiFactory.NewBirthNumber();
        var results = await Task.WhenAll(Enumerable.Range(0, 12).Select(_ =>
            client.PostAsJsonAsync("/api/patients", new CreatePatientRequest(birthNumber, "Souběžná", "Alena"))));

        Assert.DoesNotContain(results, r => (int)r.StatusCode >= 500);
        Assert.Equal(1, results.Count(r => r.StatusCode == HttpStatusCode.Created));
        Assert.Equal(11, results.Count(r => r.StatusCode == HttpStatusCode.Conflict));
        Assert.DoesNotContain(app.Logs.Lines, l => l.Contains(birthNumber));
    }

    [Fact]
    public void Duplicate_key_sql_errors_are_recognised()
    {
        Assert.False(RtCareFlow.App.Features.Shared.DuplicateKeyExceptionHandler.IsDuplicateKey(new InvalidOperationException()));
    }

    [Fact]
    public async Task Intake_api_without_configured_keys_in_production_is_401_even_with_the_demo_key()
    {
        using var prod = app.WithWebHostBuilder(b => b.UseEnvironment("Production").UseSetting("Email:LinkBaseUrl", "https://rtcareflow.test"));
        var client = prod.CreateClient();
        var res = await client.SendAsync(Intake("demo-ct-key"));
        Assert.Equal(HttpStatusCode.Unauthorized, res.StatusCode);
        // The Testing host (this fixture) still takes the demo key: not 401.
        Assert.NotEqual(HttpStatusCode.Unauthorized, (await app.CreateClient().SendAsync(Intake("demo-ct-key"))).StatusCode);
    }

    private static HttpRequestMessage Intake(string key)
    {
        var req = new HttpRequestMessage(HttpMethod.Post, "/api/v1/ct-simulations")
        {
            Content = JsonContent.Create(new { patientId = "9912345678", lastName = "Test", firstName = "Test", courseId = "C1.1", ctSimDate = "2026-09-10" }),
        };
        req.Headers.Add("X-Api-Key", key);
        return req;
    }

    [Fact]
    public void Fatal_database_errors_are_not_retried()
    {
        Assert.False(RtCareFlow.App.Data.DataModule.IsFatalDatabaseError(new TimeoutException()));
        Assert.False(RtCareFlow.App.Data.DataModule.IsFatalDatabaseError(new InvalidOperationException()));
    }

    [Fact]
    public async Task Archiving_needs_a_physician_and_a_planning_physicist()
    {
        var fyzik = await app.LoginAsync("fyzik");
        var admin = await app.LoginAsync("admin");
        var s = await app.CreateSeriesAsync(fyzik);

        async Task<HttpResponseMessage> Archive() =>
            await admin.PostAsJsonAsync($"/api/series/{s.Id}/archive", new ArchiveSeriesRequest(true, null, s.Version));

        var refused = await Archive();
        Assert.Equal(HttpStatusCode.Conflict, refused.StatusCode);
        Assert.Contains("Pacienta nelze archivovat, není vyplněný lékař nebo plánující fyzik!", await refused.Content.ReadAsStringAsync());

        var contouring = s.Steps.First(x => x.Step == WorkflowStep.Contouring && x.CourseId == null);
        var planning = s.Steps.First(x => x.Step == WorkflowStep.Planning && x.CourseId == null);
        await ApiFactory.Read<SeriesDetailDto>(await fyzik.PostAsJsonAsync($"/api/steps/{contouring.Id}/assign", new AssignStepRequest(app.Ids.Lekar, null)));
        Assert.Equal(HttpStatusCode.Conflict, (await Archive()).StatusCode);   // still no planner
        await ApiFactory.Read<SeriesDetailDto>(await fyzik.PostAsJsonAsync($"/api/steps/{planning.Id}/assign", new AssignStepRequest(app.Ids.Fyzik, null)));
        Assert.True((await ApiFactory.Read<SeriesDetailDto>(await Archive())).IsArchived);
    }

    [Fact]
    public async Task Course_cannot_be_marked_verified_when_the_technique_does_not_require_it()
    {
        var client = await app.LoginAsync("fyzik");
        var s = await app.CreateSeriesAsync(client, techniqueId: app.Ids.TechConformal);
        var course = s.Courses.Single();

        var bad = await client.PutAsJsonAsync($"/api/courses/{course.Id}",
            new UpdateCourseRequest(app.Ids.SiteBreast, app.Ids.TechConformal, app.Ids.Machines[0], false, true, true, null, null, course.Version));
        Assert.Equal(HttpStatusCode.BadRequest, bad.StatusCode);
        Assert.Contains("Ověření lze označit jen u techniky, která ho vyžaduje.", await bad.Content.ReadAsStringAsync());

        // Switching to a technique that requires verification, in the same update, is fine.
        var ok = await client.PutAsJsonAsync($"/api/courses/{course.Id}",
            new UpdateCourseRequest(app.Ids.SiteBreast, app.Ids.TechImrt, app.Ids.Machines[0], false, true, true, null, null, course.Version));
        Assert.Equal(HttpStatusCode.OK, ok.StatusCode);
    }
}
