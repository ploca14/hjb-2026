using System.Diagnostics;
using System.Net.WebSockets;
using System.Security.Claims;
using System.Text.Json;
using System.Text.RegularExpressions;
using RtCareFlow.App.Auth;

namespace RtCareFlow.App.Features.Ai;

/// <summary>
/// Demo-only WebSocket relay to the Gemini Live API (BidiGenerateContent), used for live dictation.
/// The browser connects to <c>/api/ai/google/live</c> with its login cookie; the relay opens the Live socket with the
/// key from <c>Ai__ApiKey</c> and pipes JSON messages both ways. Only the Live endpoint is reachable and the first
/// message must be a <c>setup</c> for a Gemini model. Logs metadata only, never audio or text.
/// </summary>
public static partial class LiveRelay
{
    private const string LivePath =
        "ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent";

    private const int MaxMessageBytes = 1 << 20; // 1 MB: a setup or a few hundred ms of audio is far smaller

    [GeneratedRegex(@"^models/gemini-[A-Za-z0-9.\-]+$")]
    private static partial Regex AllowedModel();

    public static void MapLiveRelay(this IEndpointRouteBuilder app)
    {
        // The WebSocket middleware must run before the endpoint; MapAi is called on the WebApplication.
        if (app is IApplicationBuilder pipeline) pipeline.UseWebSockets(new WebSocketOptions { KeepAliveInterval = TimeSpan.FromSeconds(20) });

        app.MapGet("/api/ai/google/live", RelayAsync)
            .RequirePermission(Permissions.SeriesRead)
            .ExcludeFromDescription(); // not part of the REST contract / generated client
    }

    private static async Task RelayAsync(HttpContext context, IConfiguration configuration, ILoggerFactory loggerFactory)
    {
        var log = loggerFactory.CreateLogger("RtCareFlow.Ai.Live");
        var userId = context.User.FindFirstValue(ClaimTypes.NameIdentifier);

        if (!context.WebSockets.IsWebSocketRequest)
        {
            await Results.BadRequest("WebSocket expected").ExecuteAsync(context);
            return;
        }

        // Same-origin only (cookie auth + WebSocket: block cross-site socket hijacking).
        var origin = context.Request.Headers.Origin.ToString();
        if (origin.Length > 0 && (!Uri.TryCreate(origin, UriKind.Absolute, out var o) || o.Authority != context.Request.Host.Value))
        {
            await Results.StatusCode(StatusCodes.Status403Forbidden).ExecuteAsync(context);
            return;
        }

        var apiKey = configuration["Ai:ApiKey"];
        if (string.IsNullOrWhiteSpace(apiKey))
        {
            await Results.Problem("AI není nastavené: chybí proměnná prostředí Ai__ApiKey.", statusCode: 503).ExecuteAsync(context);
            return;
        }

        var baseUrl = new Uri(configuration["Ai:LiveBaseUrl"] ?? configuration["Ai:BaseUrl"] ?? "https://generativelanguage.googleapis.com/");
        var liveUri = new UriBuilder(new Uri(baseUrl, LivePath)) { Scheme = baseUrl.Scheme == "http" ? "ws" : "wss", Port = baseUrl.IsDefaultPort ? -1 : baseUrl.Port }.Uri;

        using var upstream = new ClientWebSocket();
        upstream.Options.SetRequestHeader("x-goog-api-key", apiKey);
        upstream.Options.KeepAliveInterval = TimeSpan.FromSeconds(20);
        var stopwatch = Stopwatch.StartNew();
        try
        {
            using var connectTimeout = CancellationTokenSource.CreateLinkedTokenSource(context.RequestAborted);
            connectTimeout.CancelAfter(TimeSpan.FromSeconds(10));
            await upstream.ConnectAsync(liveUri, connectTimeout.Token);
        }
        catch (Exception ex) when (ex is WebSocketException or OperationCanceledException or HttpRequestException)
        {
            log.LogWarning("Live relay for user {UserId}: upstream connect failed ({Error})", userId, ex.GetType().Name);
            await Results.StatusCode(StatusCodes.Status502BadGateway).ExecuteAsync(context);
            return;
        }

        using var client = await context.WebSockets.AcceptWebSocketAsync();
        using var cts = CancellationTokenSource.CreateLinkedTokenSource(context.RequestAborted);
        long bytesUp = 0, bytesDown = 0;
        string model = "?";

        // Browser → Gemini. The first message must be a setup for an allowed model.
        async Task PumpUp()
        {
            var first = true;
            while (true)
            {
                var msg = await ReceiveAsync(client, cts.Token);
                if (msg is null) break;
                if (first)
                {
                    first = false;
                    model = SetupModel(msg) ?? "";
                    if (!AllowedModel().IsMatch(model))
                    {
                        await client.CloseOutputAsync(WebSocketCloseStatus.PolicyViolation, "setup expected", CancellationToken.None);
                        model = "rejected";
                        break;
                    }
                }
                bytesUp += msg.Length;
                await upstream.SendAsync(msg, WebSocketMessageType.Text, true, cts.Token);
            }
        }

        // Gemini → browser. Gemini sends JSON in binary frames; the browser always gets text frames.
        async Task PumpDown()
        {
            while (true)
            {
                var msg = await ReceiveAsync(upstream, cts.Token);
                if (msg is null) break;
                bytesDown += msg.Length;
                await client.SendAsync(msg, WebSocketMessageType.Text, true, cts.Token);
            }
        }

        var up = PumpUp();
        var down = PumpDown();
        try
        {
            await Task.WhenAny(up, down);
        }
        catch
        {
            // reported below via close status
        }

        cts.Cancel();
        await CloseQuietly(upstream, WebSocketCloseStatus.NormalClosure, "");
        var status = upstream.CloseStatus ?? WebSocketCloseStatus.NormalClosure;
        // Pass the upstream reason on (e.g. a config error), so the browser can fall back.
        await CloseQuietly(client, status == WebSocketCloseStatus.Empty ? WebSocketCloseStatus.NormalClosure : status, Truncate(upstream.CloseStatusDescription));
        try { await Task.WhenAll(up, down); } catch { /* cancelled */ }

        // Metadata only: no audio, no transcript.
        log.LogInformation("Live relay {Model} for user {UserId}: {Seconds:0.0} s, {Up} B up, {Down} B down, upstream close {Status}",
            model, userId, stopwatch.Elapsed.TotalSeconds, bytesUp, bytesDown, upstream.CloseStatus?.ToString() ?? "none");
    }

    private static string? SetupModel(ReadOnlyMemory<byte> msg)
    {
        try
        {
            using var doc = JsonDocument.Parse(msg);
            return doc.RootElement.TryGetProperty("setup", out var setup) && setup.TryGetProperty("model", out var m) ? m.GetString() : null;
        }
        catch (JsonException)
        {
            return null;
        }
    }

    /// <summary>Reads one whole message; null when the socket closed or the message is too big.</summary>
    private static async Task<byte[]?> ReceiveAsync(WebSocket socket, CancellationToken ct)
    {
        var buffer = new byte[16 * 1024];
        using var ms = new MemoryStream();
        while (true)
        {
            WebSocketReceiveResult result;
            try
            {
                result = await socket.ReceiveAsync(buffer, ct);
            }
            catch (Exception ex) when (ex is WebSocketException or OperationCanceledException)
            {
                return null;
            }
            if (result.MessageType == WebSocketMessageType.Close) return null;
            ms.Write(buffer, 0, result.Count);
            if (ms.Length > MaxMessageBytes) return null;
            if (result.EndOfMessage) return ms.ToArray();
        }
    }

    private static async Task CloseQuietly(WebSocket socket, WebSocketCloseStatus status, string? reason)
    {
        if (socket.State is not (WebSocketState.Open or WebSocketState.CloseReceived)) return;
        try
        {
            using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(2));
            await socket.CloseAsync(status, reason, timeout.Token);
        }
        catch
        {
            socket.Abort();
        }
    }

    // A close reason is limited to 123 bytes in UTF-8.
    private static string Truncate(string? s) => s is null ? "" : s.Length > 60 ? s[..60] : s;
}
