using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using RtCareFlow.App.Data;
using RtCareFlow.App.Domain;

namespace RtCareFlow.App.Events;

/// <summary>One event, ready for a history panel (maps 1:1 to the API's EventDto).</summary>
public record HistoryEntry(
    long Id,
    DateTime OccurredAt,
    string Actor,
    string Type,
    string EntityType,
    int EntityId,
    /// Czech one-line summary, e.g. "Konturace přiřazena: Novák Jan".
    string Summary,
    IReadOnlyList<HistoryChange> Changes,
    string? Reason);

public record HistoryChange(string Field, string? Old, string? New);

/// <summary>Read side of the event log (lane B's GET /api/series/{id}/history calls this).</summary>
public interface IHistoryQueries
{
    /// <summary>All events of a series (incl. its courses and steps), newest first.</summary>
    Task<IReadOnlyList<HistoryEntry>> ForSeriesAsync(int seriesId, CancellationToken ct = default);

    /// <summary>All events of one entity, newest first.</summary>
    Task<IReadOnlyList<HistoryEntry>> ForEntityAsync(string entityType, int entityId, CancellationToken ct = default);
}

public sealed class HistoryQueries(AppDbContext db) : IHistoryQueries
{
    public async Task<IReadOnlyList<HistoryEntry>> ForSeriesAsync(int seriesId, CancellationToken ct = default) =>
        (await db.Events.AsNoTracking().Where(e => e.SeriesId == seriesId)
            .OrderByDescending(e => e.OccurredAt).ThenByDescending(e => e.Id).ToListAsync(ct))
        .Select(ToEntry).ToList();

    public async Task<IReadOnlyList<HistoryEntry>> ForEntityAsync(string entityType, int entityId, CancellationToken ct = default) =>
        (await db.Events.AsNoTracking().Where(e => e.EntityType == entityType && e.EntityId == entityId)
            .OrderByDescending(e => e.OccurredAt).ThenByDescending(e => e.Id).ToListAsync(ct))
        .Select(ToEntry).ToList();

    public static HistoryEntry ToEntry(EventRecord e)
    {
        using var doc = JsonDocument.Parse(string.IsNullOrWhiteSpace(e.Payload) ? "{}" : e.Payload);
        var root = doc.RootElement;
        var changes = new List<HistoryChange>();
        if (root.TryGetProperty("changes", out var ch) && ch.ValueKind == JsonValueKind.Array)
        {
            foreach (var c in ch.EnumerateArray())
                changes.Add(new HistoryChange(Str(c, "field") ?? "", Str(c, "old"), Str(c, "new")));
        }
        var data = root.TryGetProperty("data", out var d) && d.ValueKind == JsonValueKind.Object ? d : default;
        return new HistoryEntry(e.Id, e.OccurredAt, e.Actor, e.Type, e.EntityType, e.EntityId, Summarize(e, data, changes), changes, e.Reason);
    }

    /// <summary>Czech one-line summary per event type.</summary>
    public static string Summarize(EventRecord e, JsonElement data, IReadOnlyList<HistoryChange> changes)
    {
        string? D(string name) => data.ValueKind == JsonValueKind.Object ? Str(data, name) : null;
        var step = Enum.TryParse<WorkflowStep>(D("step"), out var st) ? WorkflowSteps.Get(st).DisplayName : D("step");
        var changed = changes.Count > 0 ? ": " + string.Join(", ", changes.Select(c => $"{c.Field} {c.Old ?? "–"} → {c.New ?? "–"}")) : "";

        return e.Type switch
        {
            EventTypes.SeriesCreated when D("source") == "legacy" => $"Série C{D("number")} převzata z Accessu",
            EventTypes.SeriesCreated => $"Série C{D("number")} založena",
            EventTypes.SeriesUpdated => "Série upravena" + changed,
            EventTypes.SeriesArchived => "Série archivována",
            EventTypes.SeriesUnarchived => "Série vrácena z archivu",
            EventTypes.SeriesDeleted => "Série smazána",
            EventTypes.SeriesRestored => "Série obnovena",
            EventTypes.PatientDeleted => "Pacient smazán",
            EventTypes.PatientRestored => "Pacient obnoven",
            EventTypes.CourseAdded => $"Přidán kurz č. {D("number")}",
            EventTypes.CourseUpdated => "Kurz upraven" + changed,
            EventTypes.StepAssigned => D("assigneeName") is { } name ? $"{step}: přiřazeno {name}" : $"{step}: přiřazení zrušeno",
            EventTypes.StepCompleted => $"{step}: hotovo",
            EventTypes.StepReopened => $"{step}: znovu otevřeno",
            EventTypes.PatientCreated => "Pacient založen",
            EventTypes.PatientUpdated => "Pacient upraven" + changed,
            EventTypes.IntakeReceived => "Přijato z CT simulátoru",
            EventTypes.IntakeConfirmed => "Import z CT potvrzen",
            EventTypes.IntakeRejected => "Import z CT zamítnut",
            EventTypes.DataIssueResolved => $"Vyřešen datový problém: {Legacy.DataIssueRuleInfo.DisplayName(D("rule") ?? "")}",
            EventTypes.LegacyImported => "Migrace z Accessu dokončena",
            _ => e.Type + changed,
        };
    }

    private static string? Str(JsonElement obj, string name)
    {
        if (!obj.TryGetProperty(name, out var v)) return null;
        return v.ValueKind switch
        {
            JsonValueKind.Null or JsonValueKind.Undefined => null,
            JsonValueKind.String => v.GetString(),
            _ => v.GetRawText(),
        };
    }
}
