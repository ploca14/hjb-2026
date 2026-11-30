using System.Globalization;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using RtCareFlow.App.Data;
using RtCareFlow.App.Domain;
using RtCareFlow.App.Events;
using RtCareFlow.App.Features.SeriesFeature;
using RtCareFlow.App.Features.Shared;

namespace RtCareFlow.App.Features.History;

/// <summary>The series history panel: events of a series (newest first) with a Czech one-line summary.</summary>
public sealed class HistoryService(AppDbContext db)
{
    public async Task<List<EventDto>> ForSeriesAsync(int seriesId, CancellationToken ct = default)
    {
        var series = await db.Series.AsNoTracking().Where(s => s.Id == seriesId)
            .Select(s => new { s.Number, Courses = s.Courses.Select(c => new { c.Id, c.Number }).ToList() })
            .FirstOrDefaultAsync(ct) ?? throw ErrorCodes.NotFoundError("Série");
        var events = await db.Events.AsNoTracking().Where(e => e.SeriesId == seriesId)
            .OrderByDescending(e => e.OccurredAt).ThenByDescending(e => e.Id).ToListAsync(ct);

        var ctx = new SummaryContext(
            $"C{series.Number}",
            series.Courses.ToDictionary(c => c.Id, c => $"C{series.Number}.{c.Number}"),
            await db.Sites.AsNoTracking().ToDictionaryAsync(x => x.Id, x => x.Name, ct),
            await db.Techniques.AsNoTracking().ToDictionaryAsync(x => x.Id, x => x.Name, ct),
            await db.Machines.AsNoTracking().ToDictionaryAsync(x => x.Id, x => x.Name, ct));

        return events.Select(e =>
        {
            var (changes, data) = Parse(e.Payload);
            return new EventDto(e.Id, DateTime.SpecifyKind(e.OccurredAt, DateTimeKind.Utc), e.Actor, e.Type, e.EntityType, e.EntityId,
                Summarize(e, changes, data, ctx), changes, e.Reason);
        }).ToList();
    }

    private sealed record SummaryContext(
        string SeriesCode,
        Dictionary<int, string> CourseCodes,
        Dictionary<int, string> Sites,
        Dictionary<int, string> Techniques,
        Dictionary<int, string> Machines);

    private static (List<FieldChangeDto> Changes, JsonElement? Data) Parse(string payload)
    {
        try
        {
            using var doc = JsonDocument.Parse(payload);
            var changes = new List<FieldChangeDto>();
            if (doc.RootElement.TryGetProperty("changes", out var arr) && arr.ValueKind == JsonValueKind.Array)
            {
                foreach (var c in arr.EnumerateArray())
                    changes.Add(new FieldChangeDto(Str(c, "field") ?? "", Str(c, "old"), Str(c, "new")));
            }
            JsonElement? data = doc.RootElement.TryGetProperty("data", out var d) ? d.Clone() : null;
            return (changes, data);
        }
        catch (JsonException)
        {
            return ([], null);
        }
    }

    private static string? Str(JsonElement e, string name) =>
        e.TryGetProperty(name, out var v) ? v.ValueKind switch
        {
            JsonValueKind.Null or JsonValueKind.Undefined => null,
            JsonValueKind.String => v.GetString(),
            _ => v.GetRawText(),
        } : null;

    private static string Summarize(EventRecord e, List<FieldChangeDto> changes, JsonElement? data, SummaryContext ctx)
    {
        string? D(string name) => data is { ValueKind: JsonValueKind.Object } d ? Str(d, name) : null;
        var courseCode = ctx.CourseCodes.GetValueOrDefault(e.EntityId, "kurz");
        var stepName = Enum.TryParse<WorkflowStep>(D("step"), out var step) ? StepLabel(step) : null;
        var stepCourse = int.TryParse(D("courseId"), out var cid) && ctx.CourseCodes.TryGetValue(cid, out var cc) ? $" ({cc})" : "";

        return e.Type switch
        {
            EventTypes.PatientCreated => "Pacient založen",
            EventTypes.PatientUpdated => "Pacient upraven" + ChangeList(changes, ctx),
            EventTypes.SeriesCreated => $"Série {ctx.SeriesCode} založena",
            EventTypes.SeriesUpdated => $"Série {ctx.SeriesCode} upravena" + ChangeList(changes, ctx),
            EventTypes.SeriesArchived => $"Série {ctx.SeriesCode} archivována",
            EventTypes.SeriesUnarchived => $"Série {ctx.SeriesCode} vrácena z archivu",
            EventTypes.SeriesDeleted => $"Série {ctx.SeriesCode} smazána",
            EventTypes.SeriesRestored => $"Série {ctx.SeriesCode} obnovena",
            EventTypes.PatientDeleted => "Pacient smazán",
            EventTypes.PatientRestored => "Pacient obnoven",
            EventTypes.CourseAdded => $"Přidán kurz {courseCode}",
            EventTypes.CourseUpdated => $"Kurz {courseCode} upraven" + ChangeList(changes, ctx),
            EventTypes.StepAssigned when D("assigneeName") is { } name => $"{stepName}{stepCourse} {Verb(step, "přiřazen")}: {name}",
            EventTypes.StepAssigned => $"{stepName}{stepCourse} – přiřazení zrušeno",
            EventTypes.StepCompleted => $"{stepName}{stepCourse} {Verb(step, "dokončen")}"
                                        + (Enum.TryParse<WorkflowStep>(D("nextStep"), out var next) ? $", další krok: {StepLabel(next)}" : ""),
            EventTypes.StepReopened => $"{stepName}{stepCourse} znovu {Verb(step, "otevřen")}",
            EventTypes.IntakeReceived => "Přijato z CT simulace",
            EventTypes.IntakeConfirmed => "Import z CT potvrzen",
            EventTypes.IntakeRejected => "Import z CT zamítnut",
            EventTypes.DataIssueResolved => "Datová chyba vyřešena",
            _ => e.Type,
        };
    }

    private static string StepLabel(WorkflowStep step) => WorkflowSteps.Get(step).DisplayName;

    /// <summary>Czech past participle agreeing with the step name ("Konturace přiřazena", "Plánování přiřazeno").</summary>
    private static string Verb(WorkflowStep step, string stem) =>
        stem + (step is WorkflowStep.Contouring or WorkflowStep.CtSimulation ? "a" : "o");

    private static readonly Dictionary<string, string> FieldLabels = new()
    {
        ["ctSimulationDate"] = "CT simulace",
        ["contouringDate"] = "zakreslení",
        ["startDate"] = "zahájení",
        ["recordAndVerifyDate"] = "OVS",
        ["note"] = "poznámka",
        ["isArchived"] = "archiv",
        ["siteId"] = "lokalita",
        ["techniqueId"] = "technika",
        ["machineId"] = "přístroj",
        ["isPlanned"] = "naplánováno",
        ["isVerified"] = "ověřeno",
        ["isActive"] = "aktivní",
        ["lastName"] = "příjmení",
        ["firstName"] = "jméno",
    };

    private static string ChangeList(List<FieldChangeDto> changes, SummaryContext ctx) =>
        changes.Count == 0 ? "" : ": " + string.Join(", ", changes.Select(c =>
            c.Field == "note"
                ? "poznámka"
                : $"{FieldLabels.GetValueOrDefault(c.Field, c.Field)} {Value(c.Field, c.Old, ctx)} → {Value(c.Field, c.New, ctx)}"));

    private static string Value(string field, string? raw, SummaryContext ctx)
    {
        if (raw is null) return "–";
        if (DateOnly.TryParseExact(raw, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var d))
            return d.ToString("d. M. yyyy", CultureInfo.InvariantCulture);
        if (raw is "true") return "ano";
        if (raw is "false") return "ne";
        if (int.TryParse(raw, out var id))
        {
            var name = field switch
            {
                "siteId" => ctx.Sites.GetValueOrDefault(id),
                "techniqueId" => ctx.Techniques.GetValueOrDefault(id),
                "machineId" => ctx.Machines.GetValueOrDefault(id),
                _ => null,
            };
            if (name is not null) return name;
        }
        return raw;
    }
}
