// Simulated Varian ARIA Access server for the demo (lane D).
// Implements the ARIA Access JSON gateway for the requests RT-CareFlow sends; state in memory.
var builder = WebApplication.CreateBuilder(args);
builder.Services.AddHealthChecks();
var app = builder.Build();

app.MapGet("/", () => Results.Content(
    "<!doctype html><html lang=\"cs\"><meta charset=\"utf-8\"><title>Fake ARIA</title>" +
    "<body style=\"font-family:Arial,sans-serif;padding:2rem\"><h1>Fake ARIA Access</h1>" +
    "<p>Konzole příchozích požadavků – připravujeme (lane D).</p></body></html>", "text/html"));
app.MapHealthChecks("/health");

app.Run();
