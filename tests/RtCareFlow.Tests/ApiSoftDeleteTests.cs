using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using RtCareFlow.App.Domain;
using RtCareFlow.App.Events;
using RtCareFlow.App.Features.Patients;
using RtCareFlow.App.Features.SeriesFeature;

namespace RtCareFlow.Tests;

/// <summary>Admin soft delete and restore of series and patients (CONTRACTS.md § 5, permission series.delete).</summary>
[Collection("api")]
public class ApiSoftDeleteTests(ApiFactory app)
{
    private static HttpRequestMessage Delete(string url, string? reason) =>
        new(HttpMethod.Delete, url) { Content = JsonContent.Create(new DeleteRequest(reason)) };

    private static async Task<List<SeriesListItemDto>> ListAll(HttpClient c, string query = "") =>
        (await ApiFactory.Read<SeriesListResponse>(await c.GetAsync($"/api/series?pageSize=500{query}"))).Items.ToList();

    [Fact]
    public async Task Only_the_admin_may_delete_or_restore()
    {
        var lekar = await app.LoginAsync("lekar");
        var fyzik = await app.LoginAsync("fyzik");
        var s = await app.CreateSeriesAsync(fyzik);

        Assert.Equal(HttpStatusCode.Forbidden, (await lekar.SendAsync(Delete($"/api/series/{s.Id}", "x"))).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await fyzik.SendAsync(Delete($"/api/series/{s.Id}", "x"))).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await lekar.PostAsync($"/api/series/{s.Id}/restore", null)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await lekar.GetAsync("/api/series/deleted")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await lekar.SendAsync(Delete($"/api/patients/{s.Patient.Id}", "x"))).StatusCode);
        Assert.Contains(await ListAll(fyzik), i => i.Id == s.Id);
    }

    [Fact]
    public async Task A_reason_is_required()
    {
        var admin = await app.LoginAsync("admin");
        var s = await app.CreateSeriesAsync(admin);

        foreach (var reason in new[] { null, "", "   ", new string('x', 501) })
            Assert.Equal(HttpStatusCode.BadRequest, (await admin.SendAsync(Delete($"/api/series/{s.Id}", reason))).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await admin.SendAsync(Delete($"/api/patients/{s.Patient.Id}", " "))).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await admin.GetAsync($"/api/series/{s.Id}")).StatusCode);
    }

    [Fact]
    public async Task Delete_hides_the_series_writes_events_and_restore_brings_it_back()
    {
        var admin = await app.LoginAsync("admin");
        var s = await app.CreateSeriesAsync(admin);

        Assert.Equal(HttpStatusCode.NoContent, (await admin.SendAsync(Delete($"/api/series/{s.Id}", "  Založeno omylem "))).StatusCode);

        // Gone from the list, the archive, the detail, the patient and the history of live data.
        Assert.DoesNotContain(await ListAll(admin), i => i.Id == s.Id);
        Assert.DoesNotContain(await ListAll(admin, "&filter=Archived"), i => i.Id == s.Id);
        Assert.Equal(HttpStatusCode.NotFound, (await admin.GetAsync($"/api/series/{s.Id}")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await admin.SendAsync(Delete($"/api/series/{s.Id}", "znovu"))).StatusCode);
        Assert.Empty((await ApiFactory.Read<PatientDetailDto>(await admin.GetAsync($"/api/patients/{s.Patient.Id}"))).Series);

        var evt = Assert.Single(await app.EventsAsync(q => q.Where(e => e.SeriesId == s.Id && e.Type == EventTypes.SeriesDeleted)));
        Assert.Equal("Založeno omylem", evt.Reason);
        Assert.Equal("admin", app.Ids.Admin == evt.UserId ? "admin" : "other");

        var deleted = await ApiFactory.Read<List<DeletedSeriesDto>>(await admin.GetAsync("/api/series/deleted"));
        var row = Assert.Single(deleted, d => d.Id == s.Id);
        Assert.Equal("Založeno omylem", row.Reason);
        Assert.False(row.PatientDeleted);

        var restored = await ApiFactory.Read<SeriesDetailDto>(await admin.PostAsync($"/api/series/{s.Id}/restore", null));
        Assert.Equal(s.Id, restored.Id);
        Assert.Contains(await ListAll(admin), i => i.Id == s.Id);
        Assert.Single(await app.EventsAsync(q => q.Where(e => e.SeriesId == s.Id && e.Type == EventTypes.SeriesRestored)));
        Assert.DoesNotContain(await ApiFactory.Read<List<DeletedSeriesDto>>(await admin.GetAsync("/api/series/deleted")), d => d.Id == s.Id);
        Assert.Equal(HttpStatusCode.Conflict, (await admin.PostAsync($"/api/series/{s.Id}/restore", null)).StatusCode);
    }

    [Fact]
    public async Task Fhir_shows_a_deleted_series_as_entered_in_error()
    {
        var admin = await app.LoginAsync("admin");
        var s = await app.CreateSeriesAsync(admin);
        await admin.SendAsync(Delete($"/api/series/{s.Id}", "Omyl"));

        var res = await admin.GetAsync($"/fhir/r4/EpisodeOfCare/{s.Id}");
        var json = JsonDocument.Parse(await res.Content.ReadAsStringAsync()).RootElement;
        Assert.Equal("entered-in-error", json.GetProperty("status").GetString());
    }

    [Fact]
    public async Task Default_numbering_does_not_reuse_a_deleted_number_and_restore_refuses_a_taken_number()
    {
        var admin = await app.LoginAsync("admin");
        var s = await app.CreateSeriesAsync(admin, withCourse: false); // C1
        await admin.SendAsync(Delete($"/api/series/{s.Id}", "Omyl"));

        var next = await ApiFactory.Read<SeriesDetailDto>(await admin.PostAsJsonAsync($"/api/patients/{s.Patient.Id}/series",
            new CreateSeriesRequest(null, null, null, null, null)), HttpStatusCode.Created);
        Assert.Equal(2, next.Number);

        // An explicit number may re-use the deleted one; the deleted series then cannot come back.
        var reuse = await ApiFactory.Read<SeriesDetailDto>(await admin.PostAsJsonAsync($"/api/patients/{s.Patient.Id}/series",
            new CreateSeriesRequest(1, null, null, null, null)), HttpStatusCode.Created);
        Assert.Equal(1, reuse.Number);
        Assert.Equal(HttpStatusCode.Conflict, (await admin.PostAsync($"/api/series/{s.Id}/restore", null)).StatusCode);
    }

    [Fact]
    public async Task A_patient_with_live_series_cannot_be_deleted_and_its_birth_number_is_free_afterwards()
    {
        var admin = await app.LoginAsync("admin");
        var s = await app.CreateSeriesAsync(admin);
        var birth = s.Patient.BirthNumber;

        var blocked = await admin.SendAsync(Delete($"/api/patients/{s.Patient.Id}", "Duplicita"));
        Assert.Equal(HttpStatusCode.Conflict, blocked.StatusCode);

        await admin.SendAsync(Delete($"/api/series/{s.Id}", "Omyl"));
        Assert.Equal(HttpStatusCode.NoContent, (await admin.SendAsync(Delete($"/api/patients/{s.Patient.Id}", "Duplicita"))).StatusCode);
        Assert.Single(await app.EventsAsync(q => q.Where(e => e.PatientId == s.Patient.Id && e.Type == EventTypes.PatientDeleted)));

        Assert.Empty((await ApiFactory.Read<List<PatientDto>>(await admin.GetAsync($"/api/patients?search={birth}"))));
        Assert.Equal(HttpStatusCode.NotFound, (await admin.GetAsync($"/api/patients/{s.Patient.Id}")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await admin.GetAsync($"/fhir/r4/Patient/{s.Patient.Id}")).StatusCode);

        // Re-entering the same birth number works (the unique index only covers live patients).
        var again = await ApiFactory.Read<PatientDto>(await admin.PostAsJsonAsync("/api/patients",
            new CreatePatientRequest(birth, "Nová", "Pacientka")), HttpStatusCode.Created);
        Assert.NotEqual(s.Patient.Id, again.Id);

        // The old series cannot bring back its patient while the number belongs to the new one.
        Assert.Equal(HttpStatusCode.Conflict, (await admin.PostAsync($"/api/series/{s.Id}/restore", null)).StatusCode);
    }

    [Fact]
    public async Task Restoring_a_series_of_a_deleted_patient_restores_the_patient_too()
    {
        var admin = await app.LoginAsync("admin");
        var s = await app.CreateSeriesAsync(admin);
        await admin.SendAsync(Delete($"/api/series/{s.Id}", "Omyl"));
        await admin.SendAsync(Delete($"/api/patients/{s.Patient.Id}", "Omyl"));
        var row = Assert.Single(await ApiFactory.Read<List<DeletedSeriesDto>>(await admin.GetAsync("/api/series/deleted")), d => d.Id == s.Id);
        Assert.True(row.PatientDeleted);

        await ApiFactory.Read<SeriesDetailDto>(await admin.PostAsync($"/api/series/{s.Id}/restore", null));

        Assert.Equal(HttpStatusCode.OK, (await admin.GetAsync($"/api/patients/{s.Patient.Id}")).StatusCode);
        Assert.Single(await app.EventsAsync(q => q.Where(e => e.PatientId == s.Patient.Id && e.Type == EventTypes.PatientRestored)));
    }
}
