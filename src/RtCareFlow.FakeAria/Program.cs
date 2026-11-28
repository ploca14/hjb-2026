// Simulated Varian ARIA Access server for the demo (lane D).
// Implements the ARIA Access REST gateway (JSON) for the requests RT-CareFlow needs; state in memory.
using System.Diagnostics;
using System.Text;
using System.Text.Json.Nodes;
using RtCareFlow.FakeAria;

var builder = WebApplication.CreateBuilder(args);
builder.Services.AddHealthChecks();
var options = builder.Configuration.GetSection("FakeAria").Get<FakeAriaOptions>() ?? new FakeAriaOptions();
var auth = new GatewayAuth(
    builder.Configuration["Aria:ApiKey"] ?? "demo-aria-key",
    builder.Configuration["Aria:UserName"] ?? "rtcareflow",
    builder.Configuration["Aria:Password"] ?? "rtcareflow");
var state = new AriaState(options);
builder.Services.AddSingleton(options);
builder.Services.AddSingleton(state);
builder.Services.AddSingleton<AriaHandlers>();
var app = builder.Build();

var packPath = Path.IsPathRooted(options.PackPath) ? options.PackPath : Path.GetFullPath(Path.Combine(app.Environment.ContentRootPath, options.PackPath));
state.Seed(packPath, app.Logger);

app.MapGet("/", () => Results.Content(ConsolePage.Html, "text/html; charset=utf-8"));
app.MapHealthChecks("/health");

// ARIA Access REST endpoint (the guide shows both …/interop/rest/Process and …/rest/Process).
app.MapPost("/Gateway/Service.svc/interop/rest/Process", Process);
app.MapPost("/Gateway/Service.svc/rest/Process", Process);

app.MapGet("/api/fail-mode", () => Results.Ok(new { enabled = state.FailMode }));
app.MapPost("/api/fail-mode", async (HttpRequest req) =>
{
    // ?enabled=true|false, or JSON {"enabled": true}; no argument toggles.
    bool? enabled = bool.TryParse(req.Query["enabled"], out var q) ? q : null;
    if (enabled is null && req.ContentLength > 0)
    {
        try { enabled = (await JsonNode.ParseAsync(req.Body))?["enabled"]?.GetValue<bool>(); } catch (Exception) { }
    }
    state.FailMode = enabled ?? !state.FailMode;
    app.Logger.LogInformation("Fail mode {State}", state.FailMode ? "ON" : "OFF");
    return Results.Ok(new { enabled = state.FailMode });
});

app.MapGet("/api/requests", (long? after) => Results.Ok(state.Requests(after ?? 0)));
app.MapGet("/api/state", () =>
{
    lock (state.Sync)
    {
        return Results.Ok(new
        {
            failMode = state.FailMode,
            seed = state.SeedInfo,
            patients = state.Patients.Count,
            doctors = state.Doctors.Values.OrderBy(d => d.Id).Select(d => new { d.Id, d.IsOncologist, d.Source }).ToList(),
            assignments = state.Assignments.OrderByDescending(a => a.UpdatedAt).Take(50)
                .Select(a => new { a.PatientId, a.DoctorId, a.IsOncologist, a.IsPrimary, a.Comment, a.UpdatedAt }).ToList(),
        });
    }
});

app.Run();

async Task<IResult> Process(HttpRequest request, AriaHandlers handlers)
{
    var sw = Stopwatch.StartNew();
    using var reader = new StreamReader(request.Body, Encoding.UTF8);
    var body = await reader.ReadToEndAsync();
    var delay = Random.Shared.Next(options.MinLatencyMs, Math.Max(options.MinLatencyMs, options.MaxLatencyMs) + 1);
    await Task.Delay(delay);

    JsonObject? json = null;
    try { json = JsonNode.Parse(body) as JsonObject; } catch (Exception) { }
    var type = json?["__type"]?.GetValue<string>()?.Split(':')[0] ?? "(neplatný JSON)";

    AriaResult result;
    if (state.FailMode)
        result = AriaResult.GatewayError(503, "ServiceUnavailable", "ARIA Access service is temporarily unavailable (simulated outage).");
    else if (auth.CheckApiKey(request) is { } keyError)
        result = keyError;
    else if (auth.CheckBasic(request) is { } basicError)
        result = basicError;
    else if (json is null)
        result = AriaResult.GatewayError(400, "BadRequest", "An error encountered when posting a Request.");
    else
        result = handlers.Handle(type, json);

    state.Log(type, result.Status, result.Summary, (int)sw.ElapsedMilliseconds, body);
    var payload = result.Body.ToJsonString()
        .Replace(AriaResult.LinkNs, AriaResult.LinkNs.Replace("/", "\\/"))
        .Replace(AriaResult.GatewayNs, AriaResult.GatewayNs.Replace("/", "\\/"));
    if (result.Status == 401) request.HttpContext.Response.Headers.WWWAuthenticate = "Basic realm=\"ARIA Access\"";
    return Results.Content(payload, "application/json; charset=utf-8", Encoding.UTF8, result.Status);
}

/// <summary>ApiKey header + Basic authentication, as described in the reference guide.</summary>
sealed record GatewayAuth(string ApiKey, string UserName, string Password)
{
    public AriaResult? CheckApiKey(HttpRequest r) =>
        r.Headers["ApiKey"].ToString() == ApiKey ? null : AriaResult.GatewayError(400, "InvalidApiKey", "Invalid or missing API Key.");

    public AriaResult? CheckBasic(HttpRequest r)
    {
        var header = r.Headers.Authorization.ToString();
        if (header.StartsWith("Basic ", StringComparison.OrdinalIgnoreCase))
        {
            try
            {
                var decoded = Encoding.UTF8.GetString(Convert.FromBase64String(header[6..].Trim()));
                if (decoded == $"{UserName}:{Password}") return null;
            }
            catch (FormatException) { }
        }
        return AriaResult.GatewayError(401, "Unauthorized", "Unauthorized");
    }
}
