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

builder.Services.AddOpenApi(o => o.AddDocumentTransformer((doc, _, _) =>
{
    doc.Info.Version = "v1";
    // Relative server: behind the TLS proxy the app sees http://, and Scalar's "Send" would hit a blocked http URL.
    doc.Servers = [new() { Url = "/" }];
    RtCareFlow.App.CzechApiDocs.Apply(doc);   // Czech texts for /api/docs (the hospital's IT reads it)
    return Task.CompletedTask;
}));
builder.Services.AddHealthChecks();
// Strict numbers so the OpenAPI schema says `integer`, not `integer | string`.
builder.Services.ConfigureHttpJsonOptions(o =>
    o.SerializerOptions.NumberHandling = System.Text.Json.Serialization.JsonNumberHandling.Strict);

// First handler: a request the client aborted is logged at Debug and answered 499, never a logged 500.
builder.Services.AddExceptionHandler<RtCareFlow.App.ClientAbortedExceptionHandler>();

builder.Services.AddData(builder.Configuration);           // lane A (incl. legacy import)
builder.Services.AddAuth(builder.Configuration);           // lane B
builder.Services.AddFeatures();                            // lane B
builder.Services.AddIntake(builder.Configuration);         // lane D
builder.Services.AddIntegrations(builder.Configuration);   // lane D
builder.Services.AddDashboard(builder.Configuration);      // lane D
builder.Services.AddAi(builder.Configuration);             // demo-only AI (delete with Features/Ai)

var app = builder.Build();

await app.InitializeDatabaseAsync();

app.UseExceptionHandler();
app.UseStatusCodePages();
app.UseDefaultFiles();
app.UseStaticFiles();
app.UseAuthentication();
app.UseAuthorization();

app.MapOpenApi("/openapi/{documentName}.json");
app.MapScalarApiReference("/api/docs", o => o.WithOpenApiRoutePattern("/openapi/{documentName}.json"));
app.MapHealthChecks("/health");

app.MapAuthEndpoints();          // lane B
app.MapFeatureEndpoints();       // lane B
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

public partial class Program;
