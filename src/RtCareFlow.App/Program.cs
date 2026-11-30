using RtCareFlow.App;
using RtCareFlow.App.Auth;
using RtCareFlow.App.Dashboard;
using RtCareFlow.App.Data;
using RtCareFlow.App.Features;
using RtCareFlow.App.Features.Ai;
using RtCareFlow.App.Fhir;
using RtCareFlow.App.Intake;
using RtCareFlow.App.Integrations;
using RtCareFlow.App.Legacy;
using Scalar.AspNetCore;

// Composition root only. Each lane registers itself through its own extension methods.
var builder = WebApplication.CreateBuilder(args);

// Production: one clear line (Czech + English) per missing required setting, then exit; then generated API keys.
try { StartupChecks.RequireSettings(builder.Configuration, builder.Environment); }
catch (StartupConfigException e) when (StartupChecks.IsRealProcess) { Console.Error.WriteLine(e.Message); return 1; }
StartupChecks.EnsureApiKeys(builder.Configuration, builder.Environment);

builder.Services.AddOpenApi(o => o.AddDocumentTransformer((doc, _, _) =>
{
    doc.Info.Version = "v1";
    // Relative server: behind the TLS proxy the app sees http://, and Scalar's "Send" would hit a blocked http URL.
    doc.Servers = [new() { Url = "/" }];
    RtCareFlow.App.CzechApiDocs.Apply(doc);   // Czech texts for /api/docs (the hospital's IT reads it)
    return Task.CompletedTask;
}));
// /health = liveness (no checks); /health/ready = readiness (the database answers).
builder.Services.AddHealthChecks().AddCheck<RtCareFlow.App.DatabaseHealthCheck>("database", tags: ["ready"]);
builder.Services.AddRtCareFlowForwardedHeaders(builder.Configuration);
// Strict numbers so the OpenAPI schema says `integer`, not `integer | string`.
builder.Services.ConfigureHttpJsonOptions(o =>
    o.SerializerOptions.NumberHandling = System.Text.Json.Serialization.JsonNumberHandling.Strict);

// First handler: a request the client aborted is logged at Debug and answered 499, never a logged 500.
builder.Services.AddExceptionHandler<RtCareFlow.App.ClientAbortedExceptionHandler>();

builder.Services.AddPilot(builder.Configuration);
builder.Services.AddData(builder.Configuration);           // lane A (incl. legacy import)
builder.Services.AddAuth(builder.Configuration);           // lane B
builder.Services.AddFeatures();                            // lane B
builder.Services.AddIntake(builder.Configuration);         // lane D
builder.Services.AddIntegrations(builder.Configuration);   // lane D
builder.Services.AddDashboard(builder.Configuration);      // lane D
builder.Services.AddAi(builder.Configuration);             // demo-only AI (delete with Features/Ai)

var app = builder.Build();

try { await app.InitializeDatabaseAsync(); }
catch (StartupConfigException e) when (StartupChecks.IsRealProcess) { Console.Error.WriteLine(e.Message); return 1; }

// First: behind the hospital's TLS proxy the scheme and client IP come from X-Forwarded-*, and the auth cookie's
// Secure flag (SameAsRequest) depends on them. Only the configured proxies/networks are trusted.
app.UseForwardedHeaders();
app.UseSecurityHeaders();
app.UseExceptionHandler();
app.UseStatusCodePages();
app.UseDefaultFiles();
app.UseStaticFiles();
app.UseAuthentication();
app.UseMustChangePasswordGate();
app.UseAuthorization();
app.UsePilotWriteGate();

// API docs: on in Development, off elsewhere unless Docs:Enabled=true; outside Development they need a login.
// (`dotnet build` writes web/openapi.json from the services, it does not need these routes.)
if (builder.Configuration.GetValue("Docs:Enabled", app.Environment.IsDevelopment()))
{
    var docs = new IEndpointConventionBuilder[]
    {
        app.MapOpenApi("/openapi/{documentName}.json"),
        app.MapScalarApiReference("/api/docs", o => o.WithOpenApiRoutePattern("/openapi/{documentName}.json")),
    };
    if (!app.Environment.IsDevelopment())
        foreach (var d in docs) d.RequireAuthorization();
}
app.MapHealthChecks("/health", new() { Predicate = _ => false });
app.MapHealthChecks("/health/ready", new() { Predicate = r => r.Tags.Contains("ready") });

app.MapAuthEndpoints();          // lane B
app.MapFeatureEndpoints();       // lane B
app.MapPilotEndpoints();
app.MapLegacyEndpoints();        // lane A
app.MapIntakeEndpoints();        // lane D
app.MapIntegrationEndpoints();   // lane D
app.MapDashboardEndpoints();     // lane D
app.MapFhirEndpoints();          // read-only FHIR R4 projection
app.MapAi();                     // demo-only AI (delete with Features/Ai)

// Unknown /api routes are 404s; everything else is the React SPA.
app.MapFallback("/api/{**path}", () => Results.NotFound());
app.MapFallbackToFile("index.html");

app.Run();
return 0;

public partial class Program;
