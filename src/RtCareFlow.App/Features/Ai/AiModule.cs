using System.Diagnostics;
using System.Net.Http.Headers;
using System.Security.Claims;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Http.Features;
using Microsoft.EntityFrameworkCore;
using RtCareFlow.App.Auth;
using RtCareFlow.App.Features.Ai.Widgets;

namespace RtCareFlow.App.Features.Ai;

/// <summary>
/// Demo-only AI gateway (AGENTS.md § "AI features"). The browser runs the agent loop with the AI SDK and calls
/// <c>/api/ai/google/…</c>; this endpoint checks the login, adds the Gemini API key from the environment
/// (<c>Ai__ApiKey</c>) and streams the provider's response back unchanged. The key never reaches the browser.
/// Only the generateContent calls are forwarded, so it is not an open proxy.
/// </summary>
public static partial class AiModule
{
    private const string HttpClientName = "ai-google";

    [GeneratedRegex(@"^v1beta/models/(?<model>[A-Za-z0-9.\-]+):(generateContent|streamGenerateContent)$")]
    private static partial Regex AllowedPath();

    public static IServiceCollection AddAi(this IServiceCollection services, IConfiguration configuration)
    {
        services.AddHttpClient(HttpClientName, client =>
        {
            client.BaseAddress = new Uri(configuration["Ai:BaseUrl"] ?? "https://generativelanguage.googleapis.com/");
            client.Timeout = TimeSpan.FromMinutes(5);
        });

        // Widget builder: own tables (schema "ai") and the read-only "widgets" views.
        services.AddDbContext<AiDbContext>(o => o.UseSqlServer(configuration.GetConnectionString("Default"),
            sql => sql.MigrationsHistoryTable("__EFMigrationsHistory", "ai")));
        services.AddSingleton<WidgetQueryRunner>();
        // Not while the build generates openapi.json (GetDocument.Insider): there is no database then. Checked here, not via core BuildContext, to keep the AI boundary.
        if (System.Reflection.Assembly.GetEntryAssembly()?.GetName().Name != "GetDocument.Insider")
            services.AddHostedService<AiWidgetsInitializer>();
        return services;
    }

    public static IEndpointRouteBuilder MapAi(this IEndpointRouteBuilder app)
    {
        app.MapPost("/api/ai/google/{**path}", ForwardAsync)
            .RequirePermission(Permissions.SeriesRead)
            .ExcludeFromDescription(); // not part of the REST contract / generated client
        app.MapLiveRelay(); // GET /api/ai/google/live: WebSocket relay for live dictation
        WidgetEndpoints.Map(app);
        return app;
    }

    private static async Task ForwardAsync(
        string path, HttpContext context, IHttpClientFactory httpClients, IConfiguration configuration,
        ILoggerFactory loggerFactory, CancellationToken ct)
    {
        var log = loggerFactory.CreateLogger("RtCareFlow.Ai");
        var apiKey = configuration["Ai:ApiKey"];
        if (string.IsNullOrWhiteSpace(apiKey))
        {
            await Results.Problem("AI není nastavené: chybí proměnná prostředí Ai__ApiKey.", statusCode: 503).ExecuteAsync(context);
            return;
        }

        var match = AllowedPath().Match(path);
        if (!match.Success)
        {
            await Results.NotFound().ExecuteAsync(context);
            return;
        }

        var query = context.Request.Query["alt"] == "sse" ? "?alt=sse" : "";
        using var request = new HttpRequestMessage(HttpMethod.Post, path + query)
        {
            Content = new StreamContent(context.Request.Body),
        };
        request.Content.Headers.ContentType = MediaTypeHeaderValue.Parse(context.Request.ContentType ?? "application/json");
        request.Headers.Add("x-goog-api-key", apiKey); // the browser's placeholder key is never forwarded

        var stopwatch = Stopwatch.StartNew();
        using var response = await httpClients.CreateClient(HttpClientName)
            .SendAsync(request, HttpCompletionOption.ResponseHeadersRead, ct);

        context.Response.StatusCode = (int)response.StatusCode;
        context.Response.ContentType = response.Content.Headers.ContentType?.ToString() ?? "application/json";
        context.Response.Headers.CacheControl = "no-cache";
        context.Features.Get<IHttpResponseBodyFeature>()?.DisableBuffering();

        await using var upstream = await response.Content.ReadAsStreamAsync(ct);
        var buffer = new byte[8192];
        int read;
        while ((read = await upstream.ReadAsync(buffer, ct)) > 0)
        {
            await context.Response.Body.WriteAsync(buffer.AsMemory(0, read), ct);
            await context.Response.Body.FlushAsync(ct); // stream token by token
        }

        // Metadata only: no prompts, no patient data.
        log.LogInformation("AI {Model} for user {UserId}: {Status} in {Elapsed} ms",
            match.Groups["model"].Value, context.User.FindFirstValue(ClaimTypes.NameIdentifier),
            (int)response.StatusCode, stopwatch.ElapsedMilliseconds);
    }
}
