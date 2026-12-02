using System.Collections.Concurrent;
using System.Net;
using System.Net.Http.Json;
using System.Text;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using RtCareFlow.App.Auth;
using RtCareFlow.App.Data;

namespace RtCareFlow.Tests;

/// <summary>
/// The AI gateway sends a slow-starting assistant stream once more (AiModule.SlowStartRetry), before anything reaches the
/// browser. A fake Gemini answers the first call after 3 s and every later call at once.
/// </summary>
public class AiGatewayRetryTests
{
    private const string Payload = """{"contents":[{"role":"user","parts":[{"text":"Co dnes hoří?"}]}]}""";

    /// <summary>A stand-in for generativelanguage.googleapis.com on a free local port.</summary>
    private sealed class FakeGemini : IAsyncDisposable
    {
        private readonly WebApplication app;
        private int calls;
        public ConcurrentQueue<(string Body, string Key)> Requests { get; } = new();
        public int Calls => calls;
        public string BaseUrl => app.Urls.First() + "/";

        public FakeGemini()
        {
            var builder = WebApplication.CreateSlimBuilder();
            builder.WebHost.UseUrls("http://127.0.0.1:0");
            app = builder.Build();
            app.MapPost("/{**path}", async (HttpContext ctx) =>
            {
                var n = Interlocked.Increment(ref calls);
                Requests.Enqueue((await new StreamReader(ctx.Request.Body).ReadToEndAsync(), ctx.Request.Headers["x-goog-api-key"].ToString()));
                if (n == 1)
                {
                    try { await Task.Delay(TimeSpan.FromSeconds(3), ctx.RequestAborted); }
                    catch (OperationCanceledException) { return; } // the gateway gave up on this one
                }
                ctx.Response.ContentType = "text/event-stream";
                await ctx.Response.WriteAsync(n == 1 ? "data: slow\n\n" : "data: fast\n\n");
            });
        }

        public Task StartAsync() => app.StartAsync();
        public async ValueTask DisposeAsync() => await app.DisposeAsync();
    }

    private sealed class AiFactory(string database, string baseUrl, string? retrySeconds) : WebApplicationFactory<Program>
    {
        private string ConnectionString =>
            (Environment.GetEnvironmentVariable("RTCF_TEST_SQL") ?? "Server=localhost,1433;User Id=sa;Password=RtCareFlow!2026;TrustServerCertificate=True;Encrypt=False")
            + ";Database=" + (Environment.GetEnvironmentVariable("RTCF_TEST_DB") ?? "RtCareFlow_B_Tests") + database;

        protected override void ConfigureWebHost(IWebHostBuilder builder)
        {
            builder.UseEnvironment("Testing");
            builder.UseSetting("ConnectionStrings:Default", ConnectionString);
            builder.UseSetting("Auth:KeysPath", Path.Combine(Path.GetTempPath(), "rtcf-test-keys-" + Guid.NewGuid().ToString("N")));
            builder.UseSetting("Seed:DemoPassword", ApiFactory.Password);
            builder.UseSetting("Ai:ApiKey", "test-key");
            builder.UseSetting("Ai:BaseUrl", baseUrl);
            if (retrySeconds is not null) builder.UseSetting("Ai:SlowStartRetrySeconds", retrySeconds);
        }

        public async Task<HttpClient> StartAndLoginAsync()
        {
            await using (var db = new AppDbContext(new DbContextOptionsBuilder<AppDbContext>().UseSqlServer(ConnectionString).Options))
                await db.Database.EnsureDeletedAsync();
            var client = CreateClient();
            (await client.PostAsJsonAsync("/api/auth/login", new LoginRequest("fyzik", ApiFactory.Password))).EnsureSuccessStatusCode();
            return client;
        }
    }

    private static StringContent Json() => new(Payload, Encoding.UTF8, "application/json");

    [Fact]
    public async Task A_silent_stream_is_sent_once_more_with_the_same_body_and_only_the_second_answer_reaches_the_browser()
    {
        await using var gemini = new FakeGemini();
        await gemini.StartAsync();
        await using var app = new AiFactory("_AiRetry", gemini.BaseUrl, "1");
        var client = await app.StartAndLoginAsync();

        var response = await client.PostAsync("/api/ai/google/v1beta/models/gemini-4-hydrogen:streamGenerateContent?alt=sse", Json());

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal("data: fast\n\n", await response.Content.ReadAsStringAsync());
        Assert.Equal(2, gemini.Calls);
        Assert.All(gemini.Requests, r =>
        {
            Assert.Equal(Payload, r.Body);
            Assert.Equal("test-key", r.Key);
        });
    }

    [Fact]
    public async Task A_plain_generateContent_waits_for_its_answer_and_is_never_sent_twice()
    {
        await using var gemini = new FakeGemini();
        await gemini.StartAsync();
        await using var app = new AiFactory("_AiNoRetryPlain", gemini.BaseUrl, "1");
        var client = await app.StartAndLoginAsync();

        var response = await client.PostAsync("/api/ai/google/v1beta/models/gemini-4-hydrogen:generateContent", Json());

        Assert.Equal("data: slow\n\n", await response.Content.ReadAsStringAsync());
        Assert.Equal(1, gemini.Calls);
    }

    [Fact]
    public async Task Without_a_setting_a_non_Google_base_url_gets_no_retry()
    {
        await using var gemini = new FakeGemini();
        await gemini.StartAsync();
        await using var app = new AiFactory("_AiNoRetryLocal", gemini.BaseUrl, null); // like the local-ai proxy
        var client = await app.StartAndLoginAsync();

        var response = await client.PostAsync("/api/ai/google/v1beta/models/gemini-4-hydrogen:streamGenerateContent?alt=sse", Json());

        Assert.Equal("data: slow\n\n", await response.Content.ReadAsStringAsync());
        Assert.Equal(1, gemini.Calls);
    }
}
