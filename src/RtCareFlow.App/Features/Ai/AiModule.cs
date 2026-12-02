using System.Diagnostics;
using System.Globalization;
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
/// <para>
/// "AI off" is real, decided by presence of configuration (no flag): without <c>Ai:ApiKey</c> the Gemini proxy, the live
/// relay and the widget endpoints are not mapped (404) and the widget database setup never runs (no <c>ai</c> /
/// <c>widgets</c> schema). <c>/api/ai/transcribe</c> follows <c>Ai:TranscribeUrl</c> on its own.
/// </para>
/// </summary>
public static partial class AiModule
{
    private const string HttpClientName = "ai-google";
    private const string TranscribeClientName = "ai-transcribe";
    private const int MaxAudioBytes = 16 * 1024 * 1024; // ~8 min of 16 kHz PCM16; the browser stops at 2 min
    private const int MaxPromptChars = 1000;

    [GeneratedRegex(@"^v1beta/models/(?<model>[A-Za-z0-9.\-]+):(generateContent|streamGenerateContent)$")]
    private static partial Regex AllowedPath();

    /// <summary>The assistant (Gemini proxy, live relay, widget builder) is on only with a key.</summary>
    private static bool AssistantOn(IConfiguration configuration) => !string.IsNullOrWhiteSpace(configuration["Ai:ApiKey"]);

    /// <summary>Local dictation is on only with a speech-to-text server.</summary>
    private static bool TranscribeOn(IConfiguration configuration) => !string.IsNullOrWhiteSpace(configuration["Ai:TranscribeUrl"]);

    public static IServiceCollection AddAi(this IServiceCollection services, IConfiguration configuration)
    {
        // Local speech-to-text (Whisper) for dictation, optional: Ai:TranscribeUrl is the server's base address.
        if (TranscribeOn(configuration))
            services.AddHttpClient(TranscribeClientName, client => client.Timeout = TimeSpan.FromMinutes(3));

        if (!AssistantOn(configuration)) return services; // nothing else: no HTTP client, no AiDbContext, no initializer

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
        var configuration = app.ServiceProvider.GetRequiredService<IConfiguration>();

        if (TranscribeOn(configuration))
            app.MapPost("/api/ai/transcribe", TranscribeAsync)
                .RequirePermission(Permissions.SeriesRead)
                .ExcludeFromDescription();

        if (!AssistantOn(configuration)) return app;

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

        var isStream = context.Request.Query["alt"] == "sse";
        var query = isStream ? "?alt=sse" : "";
        var contentType = MediaTypeHeaderValue.Parse(context.Request.ContentType ?? "application/json");
        // Buffered, so a slow-starting stream can be sent once more (one assistant request is ~15k tokens, well under 1 MB).
        using var body = new MemoryStream();
        await context.Request.Body.CopyToAsync(body, ct);
        var payload = body.ToArray();

        // Only the assistant's streams (streamText) are retried, and only before the first byte reaches the browser, so
        // nothing is ever duplicated. A plain generateContent (widget builder, dictation clean-up) may legitimately take long.
        var retryAfter = isStream ? SlowStartRetry(configuration) : TimeSpan.Zero;
        var client = httpClients.CreateClient(HttpClientName);
        var model = match.Groups["model"].Value;
        var stopwatch = Stopwatch.StartNew();
        HttpResponseMessage? response = null;
        Stream? upstream = null;
        var buffer = new byte[8192];
        var read = 0;
        var attempts = 0;
        try
        {
            while (true)
            {
                attempts++;
                var lastTry = attempts > 1 || retryAfter <= TimeSpan.Zero;
                using var window = CancellationTokenSource.CreateLinkedTokenSource(ct);
                if (!lastTry) window.CancelAfter(retryAfter);
                using var request = new HttpRequestMessage(HttpMethod.Post, path + query) { Content = new ByteArrayContent(payload) };
                request.Content.Headers.ContentType = contentType;
                request.Headers.Add("x-goog-api-key", apiKey); // the browser's placeholder key is never forwarded
                try
                {
                    response = await client.SendAsync(request, HttpCompletionOption.ResponseHeadersRead, window.Token);
                    upstream = await response.Content.ReadAsStreamAsync(window.Token);
                    read = await upstream.ReadAsync(buffer, window.Token); // the first bytes; nothing has gone to the browser yet
                    break;
                }
                catch (OperationCanceledException) when (!lastTry && !ct.IsCancellationRequested)
                {
                    upstream?.Dispose();
                    response?.Dispose();
                    (upstream, response) = (null, null);
                    log.LogWarning("AI {Model}: no first byte in {Seconds} s, sending the request once more",
                        model, retryAfter.TotalSeconds);
                }
            }

            context.Response.StatusCode = (int)response!.StatusCode; // set by the try that broke out of the loop
            context.Response.ContentType = response.Content.Headers.ContentType?.ToString() ?? "application/json";
            context.Response.Headers.CacheControl = "no-cache";
            context.Features.Get<IHttpResponseBodyFeature>()?.DisableBuffering();

            while (read > 0)
            {
                await context.Response.Body.WriteAsync(buffer.AsMemory(0, read), ct);
                await context.Response.Body.FlushAsync(ct); // stream token by token
                read = await upstream!.ReadAsync(buffer, ct);
            }

            // Metadata only: no prompts, no patient data.
            log.LogInformation("AI {Model} for user {UserId}: {Status} in {Elapsed} ms, attempt {Attempt}",
                model, context.User.FindFirstValue(ClaimTypes.NameIdentifier),
                (int)response.StatusCode, stopwatch.ElapsedMilliseconds, attempts);
        }
        finally
        {
            upstream?.Dispose();
            response?.Dispose();
        }
    }

    /// <summary>
    /// How long a streamed call may stay silent before the gateway sends it once more. Gemini usually sends the first
    /// bytes within 2–5 s but now and then takes 25–35 s for the same request (measured 2. 12.); a second try is quicker
    /// than waiting. <c>Ai:SlowStartRetrySeconds</c> overrides it (0 = off). Default: 10 s against Google, off for any
    /// other <c>Ai:BaseUrl</c>, because a local model (profile local-ai) is slow to start by design.
    /// </summary>
    private static TimeSpan SlowStartRetry(IConfiguration configuration)
    {
        if (double.TryParse(configuration["Ai:SlowStartRetrySeconds"], NumberStyles.Float, CultureInfo.InvariantCulture, out var seconds))
            return seconds > 0 ? TimeSpan.FromSeconds(seconds) : TimeSpan.Zero;
        var baseUrl = configuration["Ai:BaseUrl"];
        var google = string.IsNullOrWhiteSpace(baseUrl)
            || (Uri.TryCreate(baseUrl, UriKind.Absolute, out var uri) && uri.Host == "generativelanguage.googleapis.com");
        return google ? TimeSpan.FromSeconds(10) : TimeSpan.Zero;
    }

    /// <summary>
    /// Local dictation: a WAV body goes to an OpenAI-compatible speech-to-text server on the hospital's own network
    /// (<c>Ai:TranscribeUrl</c> + <c>/v1/audio/transcriptions</c>: speaches, whisper.cpp server, LocalAI, vLLM) and
    /// <c>{ text }</c> comes back. Optional <c>?prompt=</c> is the vocabulary (step and staff names) for the model.
    /// Neither the audio nor the text is logged.
    /// </summary>
    private static async Task<IResult> TranscribeAsync(
        HttpContext context, IHttpClientFactory httpClients, IConfiguration configuration,
        ILoggerFactory loggerFactory, CancellationToken ct)
    {
        var baseUrl = configuration["Ai:TranscribeUrl"];
        if (string.IsNullOrWhiteSpace(baseUrl))
            return Results.Problem("Lokální diktování není nastavené: chybí proměnná prostředí Ai__TranscribeUrl.", statusCode: 503);

        if (context.Request.ContentLength > MaxAudioBytes)
            return Results.StatusCode(StatusCodes.Status413PayloadTooLarge);
        using var audio = new MemoryStream();
        var buffer = new byte[81920];
        int read;
        while ((read = await context.Request.Body.ReadAsync(buffer, ct)) > 0)
        {
            if (audio.Length + read > MaxAudioBytes) return Results.StatusCode(StatusCodes.Status413PayloadTooLarge);
            audio.Write(buffer, 0, read);
        }
        if (audio.Length == 0) return Results.BadRequest();
        audio.Position = 0;

        using var form = new MultipartFormDataContent();
        var file = new StreamContent(audio);
        file.Headers.ContentType = MediaTypeHeaderValue.Parse("audio/wav");
        form.Add(file, "file", "audio.wav");
        form.Add(new StringContent(configuration["Ai:TranscribeModel"] ?? "Systran/faster-whisper-small"), "model");
        form.Add(new StringContent("cs"), "language");
        form.Add(new StringContent("json"), "response_format");
        var prompt = context.Request.Query["prompt"].ToString();
        if (!string.IsNullOrWhiteSpace(prompt))
            form.Add(new StringContent(prompt.Length > MaxPromptChars ? prompt[..MaxPromptChars] : prompt), "prompt");

        var url = baseUrl.TrimEnd('/') + "/v1/audio/transcriptions";
        var log = loggerFactory.CreateLogger("RtCareFlow.Ai");
        var stopwatch = Stopwatch.StartNew();
        try
        {
            using var response = await httpClients.CreateClient(TranscribeClientName).PostAsync(url, form, ct);
            // Metadata only: never the audio or the text.
            log.LogInformation("Transcribe for user {UserId}: {Status} in {Elapsed} ms",
                context.User.FindFirstValue(ClaimTypes.NameIdentifier), (int)response.StatusCode, stopwatch.ElapsedMilliseconds);
            if (!response.IsSuccessStatusCode)
                return Results.Problem("Server pro přepis řeči odpověděl chybou.", statusCode: 502);
            using var json = System.Text.Json.JsonDocument.Parse(await response.Content.ReadAsStringAsync(ct));
            var text = json.RootElement.TryGetProperty("text", out var t) ? t.GetString() ?? "" : "";
            return Results.Json(new { text = text.Trim() });
        }
        catch (Exception e) when (e is HttpRequestException or TaskCanceledException or System.Text.Json.JsonException && !ct.IsCancellationRequested)
        {
            log.LogWarning("Transcribe server unreachable or invalid answer: {Type}", e.GetType().Name);
            return Results.Problem("Server pro přepis řeči neodpovídá.", statusCode: 502);
        }
    }
}
