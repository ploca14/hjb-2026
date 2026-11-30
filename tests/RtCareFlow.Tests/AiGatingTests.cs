using System.Net;
using System.Net.Http.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;
using RtCareFlow.App.Auth;
using RtCareFlow.App.Data;

namespace RtCareFlow.Tests;

/// <summary>
/// "AI off" is real (AGENTS.md § "AI features"): without Ai:ApiKey the Gemini proxy, the live relay and the widget
/// endpoints do not exist (404) and no "ai" / "widgets" schema is created; /api/ai/transcribe follows Ai:TranscribeUrl.
/// Each case runs the real app against its own database.
/// </summary>
public class AiGatingTests
{
    private sealed class AiFactory(string database, string? apiKey, string? transcribeUrl) : WebApplicationFactory<Program>
    {
        public string ConnectionString =>
            (Environment.GetEnvironmentVariable("RTCF_TEST_SQL") ?? "Server=localhost,1433;User Id=sa;Password=RtCareFlow!2026;TrustServerCertificate=True;Encrypt=False")
            + ";Database=" + (Environment.GetEnvironmentVariable("RTCF_TEST_DB") ?? "RtCareFlow_B_Tests") + database;

        protected override void ConfigureWebHost(IWebHostBuilder builder)
        {
            builder.UseEnvironment("Testing");
            builder.UseSetting("ConnectionStrings:Default", ConnectionString);
            builder.UseSetting("Auth:KeysPath", Path.Combine(Path.GetTempPath(), "rtcf-test-keys-" + Guid.NewGuid().ToString("N")));
            builder.UseSetting("Seed:DemoPassword", ApiFactory.Password);
            builder.UseSetting("Ai:ApiKey", apiKey ?? "");
            builder.UseSetting("Ai:TranscribeUrl", transcribeUrl ?? "");
        }

        public async Task StartFreshAsync()
        {
            await using var db = new AppDbContext(new DbContextOptionsBuilder<AppDbContext>().UseSqlServer(ConnectionString).Options);
            await db.Database.EnsureDeletedAsync();
            _ = Services; // starts the host: core migrations, seed, and (with a key) the AI widget setup
        }

        public async Task<HttpClient> LoginAsync()
        {
            var client = CreateClient();
            var response = await client.PostAsJsonAsync("/api/auth/login", new LoginRequest("fyzik", ApiFactory.Password));
            response.EnsureSuccessStatusCode();
            return client;
        }

        public async Task<bool> AiSchemaExistsAsync()
        {
            await using var conn = new SqlConnection(ConnectionString);
            await conn.OpenAsync();
            await using var cmd = new SqlCommand("SELECT COUNT(*) FROM sys.schemas WHERE name IN ('ai', 'widgets')", conn);
            return (int)(await cmd.ExecuteScalarAsync())! > 0;
        }
    }

    [Fact]
    public async Task Without_a_key_the_assistant_endpoints_do_not_exist_and_no_ai_schema_is_created()
    {
        await using var app = new AiFactory("_AiOff", null, null);
        await app.StartFreshAsync();
        var client = await app.LoginAsync();

        Assert.Equal(HttpStatusCode.NotFound, (await client.PostAsync("/api/ai/google/v1beta/models/gemini-x:generateContent", new StringContent("{}"))).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await client.GetAsync("/api/ai/google/live")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await client.GetAsync("/api/ai/widgets/schema")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await client.GetAsync("/api/ai/widgets")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await client.GetAsync("/api/ai/dashboard/layout")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await client.PostAsync("/api/ai/transcribe", new ByteArrayContent([1]))).StatusCode);
        Assert.False(await app.AiSchemaExistsAsync());
    }

    [Fact]
    public async Task With_a_key_the_assistant_endpoints_are_mapped_and_the_widget_setup_runs()
    {
        await using var app = new AiFactory("_AiOn", "test-key", null);
        await app.StartFreshAsync();
        var client = await app.LoginAsync();

        Assert.Equal(HttpStatusCode.OK, (await client.GetAsync("/api/ai/widgets/schema")).StatusCode);
        // Mapped: a path the proxy does not allow is its own 404 (not the missing route); the key is never needed by the browser.
        Assert.Equal(HttpStatusCode.NotFound, (await client.PostAsync("/api/ai/google/v1beta/other", new StringContent("{}"))).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await client.GetAsync("/api/ai/google/live")).StatusCode); // "WebSocket expected"
        Assert.True(await app.AiSchemaExistsAsync());
        // The transcribe endpoint is a separate switch: no TranscribeUrl, no route.
        Assert.Equal(HttpStatusCode.NotFound, (await client.PostAsync("/api/ai/transcribe", new ByteArrayContent([1]))).StatusCode);
    }

    [Fact]
    public async Task Transcribe_follows_its_own_url_without_the_assistant()
    {
        await using var app = new AiFactory("_AiDictation", null, "http://127.0.0.1:1");
        await app.StartFreshAsync();
        var client = await app.LoginAsync();

        // Mapped: the (unreachable) speech server is a 502 from the endpoint, not a missing route.
        Assert.Equal(HttpStatusCode.BadGateway, (await client.PostAsync("/api/ai/transcribe", new ByteArrayContent([1, 2, 3]))).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await client.GetAsync("/api/ai/widgets/schema")).StatusCode);
        Assert.False(await app.AiSchemaExistsAsync());
    }
}
