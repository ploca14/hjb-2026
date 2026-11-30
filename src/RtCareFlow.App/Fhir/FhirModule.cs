using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.AspNetCore.WebUtilities;
using RtCareFlow.App.Auth;
using RtCareFlow.App.Data;
using RtCareFlow.App.Domain;

namespace RtCareFlow.App.Fhir;

/// <summary>Read-only FHIR R4 projection over RT-CareFlow's existing data model.</summary>
public static class FhirModule
{
    private const string FhirJson = "application/fhir+json; charset=utf-8";

    public static IEndpointRouteBuilder MapFhirEndpoints(this IEndpointRouteBuilder app)
    {
        app.MapGet("/fhir/r4/metadata", (HttpContext http) => Json(Capability(http)))
            .AllowAnonymous().WithTags("FHIR R4").WithSummary("FHIR R4 capability statement")
            .Produces<object>(contentType: "application/fhir+json");

        var fhir = app.MapGroup("/fhir/r4").WithTags("FHIR R4").RequirePermission(Permissions.SeriesRead);
        fhir.MapGet("/Patient", SearchPatients).WithSummary("Search patients")
            .Produces<object>(contentType: "application/fhir+json");
        fhir.MapGet("/Patient/{id}", ReadPatient).WithSummary("Read patient")
            .Produces<object>(contentType: "application/fhir+json").Produces(404, contentType: "application/fhir+json");
        fhir.MapGet("/EpisodeOfCare", SearchEpisodes).WithSummary("Search radiotherapy series as episodes of care")
            .Produces<object>(contentType: "application/fhir+json");
        fhir.MapGet("/EpisodeOfCare/{id}", ReadEpisode).WithSummary("Read radiotherapy series")
            .Produces<object>(contentType: "application/fhir+json").Produces(404, contentType: "application/fhir+json");
        fhir.MapGet("/Task", SearchTasks).WithSummary("Search workflow steps as tasks")
            .Produces<object>(contentType: "application/fhir+json");
        fhir.MapGet("/Task/{id}", ReadTask).WithSummary("Read workflow step")
            .Produces<object>(contentType: "application/fhir+json").Produces(404, contentType: "application/fhir+json");
        return app;
    }

    private static async Task<IResult> SearchPatients(HttpContext http, AppDbContext db, string? identifier, string? name, int? _count, int? offset, CancellationToken ct)
    {
        var q = db.Patients.AsNoTracking().Where(p => !p.IsDeleted);
        if (!string.IsNullOrWhiteSpace(identifier))
        {
            var value = identifier[(identifier.LastIndexOf('|') + 1)..];
            q = q.Where(p => p.BirthNumber == value);
        }
        if (!string.IsNullOrWhiteSpace(name)) q = q.Where(p => p.FirstName.Contains(name) || p.LastName.Contains(name));
        var total = await q.CountAsync(ct);
        var count = Count(_count); var start = Math.Max(0, offset ?? 0);
        var rows = await q.OrderBy(p => p.Id).Skip(start).Take(count).ToListAsync(ct);
        return Bundle(http, rows.Select(PatientResource).Cast<object>().ToList(), total, start, count);
    }

    private static async Task<IResult> ReadPatient(string id, AppDbContext db, CancellationToken ct)
    {
        if (!int.TryParse(id, out var key)) return NotFound("Patient", id);
        var row = await db.Patients.AsNoTracking().FirstOrDefaultAsync(p => p.Id == key && !p.IsDeleted, ct);
        return row is null ? NotFound("Patient", id) : Json(PatientResource(row));
    }

    private static async Task<IResult> SearchEpisodes(HttpContext http, AppDbContext db, string? patient, string? status, int? _count, int? offset, CancellationToken ct)
    {
        IQueryable<Series> q = db.Series.AsNoTracking().Include(s => s.Patient);
        if (ParsePatientId(patient) is { } patientId) q = q.Where(s => s.PatientId == patientId);
        if (!string.IsNullOrWhiteSpace(status)) q = status.Equals("finished", StringComparison.OrdinalIgnoreCase)
            ? q.Where(s => s.IsArchived && !s.IsDeleted) : status.Equals("active", StringComparison.OrdinalIgnoreCase)
                ? q.Where(s => !s.IsArchived && !s.IsDeleted) : status.Equals("entered-in-error", StringComparison.OrdinalIgnoreCase)
                    ? q.Where(s => s.IsDeleted) : q.Where(_ => false);
        var total = await q.CountAsync(ct);
        var count = Count(_count); var start = Math.Max(0, offset ?? 0);
        var rows = await q.OrderBy(s => s.Id).Skip(start).Take(count).ToListAsync(ct);
        return Bundle(http, rows.Select(EpisodeResource).Cast<object>().ToList(), total, start, count);
    }

    private static async Task<IResult> ReadEpisode(string id, AppDbContext db, CancellationToken ct)
    {
        if (!int.TryParse(id, out var key)) return NotFound("EpisodeOfCare", id);
        var row = await db.Series.AsNoTracking().Include(s => s.Patient).FirstOrDefaultAsync(s => s.Id == key, ct);
        return row is null ? NotFound("EpisodeOfCare", id) : Json(EpisodeResource(row));
    }

    private static async Task<IResult> SearchTasks(HttpContext http, AppDbContext db, string? patient, string? status, int? _count, int? offset, CancellationToken ct)
    {
        IQueryable<WorkflowStepState> q = db.StepStates.AsNoTracking().Include(s => s.Series).ThenInclude(s => s.Patient)
            .Include(s => s.Course).Include(s => s.Assignee);
        if (ParsePatientId(patient) is { } patientId) q = q.Where(s => s.Series.PatientId == patientId);
        if (!string.IsNullOrWhiteSpace(status))
        {
            var mapped = status.ToLowerInvariant() switch
            {
                "requested" or "received" => StepStatus.Pending,
                "in-progress" => StepStatus.Open,
                "completed" => StepStatus.Done,
                "cancelled" => StepStatus.NotApplicable,
                _ => (StepStatus?)null,
            };
            if (mapped is null) return Bundle(http, [], 0, 0, Count(_count));
            q = q.Where(s => s.Status == mapped.Value);
        }
        var total = await q.CountAsync(ct);
        var count = Count(_count); var start = Math.Max(0, offset ?? 0);
        var rows = await q.OrderBy(s => s.Id).Skip(start).Take(count).ToListAsync(ct);
        var defs = await db.StepDefinitions.AsNoTracking().ToDictionaryAsync(d => d.Step, ct);
        return Bundle(http, rows.Select(s => TaskResource(s, defs[s.Step])).Cast<object>().ToList(), total, start, count);
    }

    private static async Task<IResult> ReadTask(string id, AppDbContext db, CancellationToken ct)
    {
        if (!int.TryParse(id, out var key)) return NotFound("Task", id);
        var row = await db.StepStates.AsNoTracking().Include(s => s.Series).ThenInclude(s => s.Patient)
            .Include(s => s.Course).Include(s => s.Assignee).FirstOrDefaultAsync(s => s.Id == key, ct);
        if (row is null) return NotFound("Task", id);
        var def = await db.StepDefinitions.AsNoTracking().SingleAsync(d => d.Step == row.Step, ct);
        return Json(TaskResource(row, def));
    }

    private static object PatientResource(Patient p) => new
    {
        resourceType = "Patient", id = p.Id.ToString(),
        identifier = new[] { new { use = "official", system = "https://rtcareflow.mou.cz/identifier/birth-number", value = p.BirthNumber } },
        name = new[] { new { use = "official", family = p.LastName, given = new[] { p.FirstName } } },
    };

    private static object EpisodeResource(Series s) => new
    {
        resourceType = "EpisodeOfCare", id = s.Id.ToString(),
        identifier = new[] { new { system = "https://rtcareflow.mou.cz/identifier/series", value = s.Code } },
        status = s.IsDeleted ? "entered-in-error" : s.IsArchived ? "finished" : "active",
        patient = new { reference = $"Patient/{s.PatientId}", display = $"{s.Patient.FirstName} {s.Patient.LastName}" },
        period = s.StartDate is null ? null : new { start = s.StartDate.Value.ToString("yyyy-MM-dd") },
        extension = new object?[]
        {
            DateExtension("ct-simulation-date", s.CtSimulationDate),
            DateExtension("contouring-date", s.ContouringDate),
            DateExtension("record-and-verify-date", s.RecordAndVerifyDate),
        }.Where(e => e is not null).ToArray(),
    };

    private static object TaskResource(WorkflowStepState s, WorkflowStepDefinition d) => new
    {
        resourceType = "Task", id = s.Id.ToString(),
        identifier = new[] { new { system = "https://rtcareflow.mou.cz/identifier/workflow-step", value = $"{s.Series.Code}:{s.Step}:{s.CourseId?.ToString() ?? "series"}" } },
        status = s.Status switch { StepStatus.Pending => "requested", StepStatus.Open => "in-progress", StepStatus.Done => "completed", _ => "cancelled" },
        intent = "order", code = new { text = d.DisplayName },
        @for = new { reference = $"Patient/{s.Series.PatientId}", display = $"{s.Series.Patient.FirstName} {s.Series.Patient.LastName}" },
        focus = new { reference = $"EpisodeOfCare/{s.SeriesId}", display = s.Series.Code },
        owner = s.Assignee is null ? null : new { display = s.Assignee.DisplayName },
        executionPeriod = s.CompletedAt is null ? null : new { end = s.CompletedAt.Value.ToString("O") },
        restriction = s.DueDate is null ? null : new { period = new { end = s.DueDate.Value.ToString("yyyy-MM-dd") } },
        note = s.Course is null ? null : new[] { new { text = $"Course C{s.Series.Number}.{s.Course.Number}" } },
    };

    private static object? DateExtension(string code, DateOnly? date) => date is null ? null : new { url = $"https://rtcareflow.mou.cz/fhir/StructureDefinition/{code}", valueDate = date.Value.ToString("yyyy-MM-dd") };

    private static IResult Bundle(HttpContext http, IReadOnlyList<object> resources, int total, int offset, int count)
    {
        var baseUrl = $"{http.Request.Scheme}://{http.Request.Host}{http.Request.PathBase}";
        var entries = resources.Select(r => new { fullUrl = $"{baseUrl}/fhir/r4/{TypeOf(r)}/{IdOf(r)}", resource = r, search = new { mode = "match" } }).ToArray();
        var links = new List<object> { new { relation = "self", url = $"{baseUrl}{http.Request.Path}{http.Request.QueryString}" } };
        if (offset + resources.Count < total)
        {
            var query = http.Request.Query.ToDictionary(kv => kv.Key, kv => (string?)kv.Value.ToString());
            query["_count"] = count.ToString();
            query["offset"] = (offset + count).ToString();
            links.Add(new { relation = "next", url = QueryHelpers.AddQueryString($"{baseUrl}{http.Request.Path}", query) });
        }
        var bundle = new { resourceType = "Bundle", type = "searchset", total, link = links, entry = entries };
        return Json(bundle);
    }

    private static string TypeOf(object resource) => (string)resource.GetType().GetProperty("resourceType")!.GetValue(resource)!;
    private static string IdOf(object resource) => (string)resource.GetType().GetProperty("id")!.GetValue(resource)!;

    private static object Capability(HttpContext http) => new
    {
        resourceType = "CapabilityStatement", id = "rt-careflow-r4", status = "active", date = DateTime.UtcNow.ToString("yyyy-MM-dd"),
        kind = "instance", fhirVersion = "4.0.1", format = new[] { "json" },
        implementation = new { description = "RT-CareFlow read-only FHIR facade", url = $"{http.Request.Scheme}://{http.Request.Host}/fhir/r4" },
        rest = new[] { new { mode = "server", resource = new object[]
        {
            CapabilityResource("Patient", ["identifier", "name"]),
            CapabilityResource("EpisodeOfCare", ["patient", "status"]),
            CapabilityResource("Task", ["patient", "status"]),
        } } },
    };

    private static object CapabilityResource(string type, string[] search) => new
    {
        type, interaction = new[] { new { code = "read" }, new { code = "search-type" } },
        searchParam = search.Select(x => new { name = x, type = x == "status" ? "token" : x == "name" ? "string" : x == "patient" ? "reference" : "token", definition = $"http://hl7.org/fhir/SearchParameter/{type.ToLowerInvariant()}-{x}" }).ToArray(),
    };

    private static int? ParsePatientId(string? reference)
    {
        if (string.IsNullOrWhiteSpace(reference)) return null;
        return int.TryParse(reference[(reference.LastIndexOf('/') + 1)..], out var id) ? id : -1;
    }

    private static int Count(int? count) => Math.Clamp(count ?? 50, 1, 200);
    private static IResult Json(object body) => Results.Text(JsonSerializer.Serialize(body), FhirJson, statusCode: 200);
    private static IResult NotFound(string type, string id) => Results.Text(JsonSerializer.Serialize(new
    {
        resourceType = "OperationOutcome", issue = new[] { new { severity = "error", code = "not-found", diagnostics = $"{type}/{id} was not found." }, },
    }), FhirJson, statusCode: 404);
}
