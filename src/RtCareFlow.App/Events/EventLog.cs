using System.Text.Json;
using RtCareFlow.App.Data;
using RtCareFlow.App.Domain;

namespace RtCareFlow.App.Events;

/// <summary>Who is acting right now: the logged-in user, or a named system actor.</summary>
public interface ICurrentActor
{
    int? UserId { get; }
    /// <summary>User display name, or "system:intake", "system:migration", …</summary>
    string Name { get; }
}

/// <summary>A single field change in an event payload.</summary>
public record FieldChange(string Field, object? Old, object? New);

/// <summary>
/// Appends events to the append-only log. Append only ADDS the record to the current AppDbContext;
/// it is persisted by the caller's SaveChangesAsync, so it commits in the same transaction as the change.
/// </summary>
public interface IEventLog
{
    EventRecord Append(
        string type,
        string entityType,
        int entityId,
        int? seriesId = null,
        int? patientId = null,
        IEnumerable<FieldChange>? changes = null,
        object? data = null,
        string? reason = null);
}

public sealed class EventLog(AppDbContext db, ICurrentActor actor, TimeProvider clock) : IEventLog
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web)
    {
        // Keep Czech letters readable in the stored payload (it is never rendered as HTML).
        Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping,
    };

    public EventRecord Append(string type, string entityType, int entityId, int? seriesId = null, int? patientId = null,
        IEnumerable<FieldChange>? changes = null, object? data = null, string? reason = null)
    {
        var payload = new Dictionary<string, object?>();
        if (changes is not null) payload["changes"] = changes.ToList();
        if (data is not null) payload["data"] = data;

        var record = new EventRecord
        {
            OccurredAt = clock.GetUtcNow().UtcDateTime,
            UserId = actor.UserId,
            Actor = actor.Name,
            Type = type,
            EntityType = entityType,
            EntityId = entityId,
            SeriesId = seriesId,
            PatientId = patientId,
            Payload = JsonSerializer.Serialize(payload, Json),
            Reason = reason,
        };
        db.Events.Add(record);
        return record;
    }
}

/// <summary>Event type names (contract: docs/CONTRACTS.md § Event types).</summary>
public static class EventTypes
{
    public const string PatientCreated = "PatientCreated";
    public const string PatientUpdated = "PatientUpdated";
    public const string SeriesCreated = "SeriesCreated";
    public const string SeriesUpdated = "SeriesUpdated";
    public const string SeriesArchived = "SeriesArchived";
    public const string SeriesUnarchived = "SeriesUnarchived";
    /// <summary>Soft delete of a series (admin). <c>reason</c> is mandatory; <c>data: { number }</c>.</summary>
    public const string SeriesDeleted = "SeriesDeleted";
    /// <summary>A deleted series brought back (admin). <c>data: { number, patientRestored }</c>.</summary>
    public const string SeriesRestored = "SeriesRestored";
    /// <summary>Soft delete of a patient without live series (admin). <c>reason</c> is mandatory.</summary>
    public const string PatientDeleted = "PatientDeleted";
    /// <summary>A deleted patient brought back together with a restored series.</summary>
    public const string PatientRestored = "PatientRestored";
    public const string CourseAdded = "CourseAdded";
    public const string CourseUpdated = "CourseUpdated";
    public const string StepAssigned = "StepAssigned";
    public const string StepCompleted = "StepCompleted";
    public const string StepReopened = "StepReopened";
    public const string IntakeReceived = "IntakeReceived";
    public const string IntakeConfirmed = "IntakeConfirmed";
    public const string IntakeRejected = "IntakeRejected";
    public const string DataIssueResolved = "DataIssueResolved";
    public const string RoleCreated = "RoleCreated";
    public const string RoleUpdated = "RoleUpdated";
    public const string RoleDeleted = "RoleDeleted";
    public const string UserCreated = "UserCreated";
    public const string UserUpdated = "UserUpdated";
    /// <summary>A site, technique or machine added in Správa → Číselníky (EntityType = Site | Technique | Machine).</summary>
    public const string LookupCreated = "LookupCreated";
    public const string LookupUpdated = "LookupUpdated";
    public const string PilotSynced = "PilotSynced";
    public const string PilotStepUpdated = "PilotStepUpdated";
    public const string LegacyImported = "LegacyImported";
    /// <summary>An ARIA appointment export uploaded in Import → ARIA (EntityType = PatientActivity, EntityId = 0).</summary>
    public const string PatientActivityImported = "PatientActivityImported";
    /// <summary>The LU dashboard back on the configured (pack) export; the uploaded file is archived.</summary>
    public const string PatientActivityReset = "PatientActivityReset";
}

/// <summary>Fixed actor for background work (intake watcher, migration, jobs).</summary>
public sealed class SystemActor(string name) : ICurrentActor
{
    public int? UserId => null;
    public string Name { get; } = name;
}
