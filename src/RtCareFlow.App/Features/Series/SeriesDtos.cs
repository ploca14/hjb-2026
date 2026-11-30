using RtCareFlow.App.Domain;

namespace RtCareFlow.App.Features.SeriesFeature;

/// <summary>Quick filters from the Access toolbar (contract: docs/CONTRACTS.md § Series filters).</summary>
[System.Text.Json.Serialization.JsonConverter(typeof(System.Text.Json.Serialization.JsonStringEnumConverter<SeriesFilter>))]
public enum SeriesFilter
{
    All,
    Mine,
    StartingWithin3Days,
    ReadyForPlanning,
    IncompleteRecords,
    ContouringOverdue,
    Archived,
}

[System.Text.Json.Serialization.JsonConverter(typeof(System.Text.Json.Serialization.JsonStringEnumConverter<SeriesSort>))]
public enum SeriesSort
{
    StartDate,
    StartDateDesc,
    ContouringDate,
    LastName,
    CreatedAtDesc,
}

public record SeriesListResponse(
    IReadOnlyList<SeriesListItemDto> Items,
    int Total,
    int Page,
    int PageSize,
    SeriesKpisDto Kpis);

/// <summary>KPI tiles on Přehled sérií; counted over non-archived series, ignoring the active filter.</summary>
public record SeriesKpisDto(
    /// "Nezakresleno včas"
    int ContouringOverdue,
    /// "Čeká na plánujícího"
    int WaitingForPlanner,
    /// "Zahájení do 3 dnů"
    int StartingWithin3Days,
    /// "K ověření (QA)"
    int AwaitingVerification);

public record SeriesListItemDto(
    int Id,
    int PatientId,
    string BirthNumber,
    string LastName,
    string FirstName,
    int Number,
    string Code,
    string? LegacyCode,
    DateOnly? CtSimulationDate,
    DateOnly? ContouringDate,
    DateOnly? RecordAndVerifyDate,
    DateOnly? StartDate,
    /// Days from today to StartDate (negative = already started).
    int? DaysToStart,
    bool IsArchived,
    string? Note,
    /// Classic table "Staženo": DataDownload assignee.
    string? DataDownloadedByName,
    /// Classic table "Lékař": Contouring assignee.
    string? PhysicianName,
    /// Classic table "Plánuje": Planning assignee.
    string? PlannerName,
    WorkflowStep? CurrentStep,
    int? CurrentAssigneeUserId,
    string? CurrentAssigneeName,
    IReadOnlyList<StepSummaryDto> Steps,
    IReadOnlyList<CourseDto> Courses,
    SeriesHighlightsDto Highlights,
    bool HasOpenDataIssue,
    /// Opaque base64 rowversion; send it back with the form save (409 ConcurrencyConflict when the row changed meanwhile).
    string Version);

/// <summary>The orange highlights from Popis funkci.txt plus overdue steps.</summary>
public record SeriesHighlightsDto(
    /// No ContouringDate.
    bool MissingContouringDate,
    /// ContouringDate set but no Planning assignee.
    bool MissingPlanner,
    /// Any open step past its due date.
    bool HasOverdueStep);

/// <summary>One cell of the step strip (S, K, P, O, V). Course-scoped steps are aggregated per series.</summary>
public record StepSummaryDto(
    WorkflowStep Step,
    string ShortCode,
    StepStatus Status,
    bool IsLate,
    DateOnly? DueDate,
    int? AssigneeUserId,
    string? AssigneeName);

public record CourseDto(
    int Id,
    int Number,
    string Code,
    string? LegacyCode,
    int? SiteId,
    string? SiteName,
    int? TechniqueId,
    string? TechniqueName,
    bool RequiresVerification,
    int? MachineId,
    string? MachineName,
    bool IsPlanned,
    bool IsVerified,
    bool IsActive,
    string? Note,
    bool HasOpenDataIssue,
    /// Opaque base64 rowversion; send it back with the form save (409 ConcurrencyConflict when the row changed meanwhile).
    string Version);

public record StepDto(
    int Id,
    WorkflowStep Step,
    string DisplayName,
    string ShortCode,
    int Order,
    StepScope Scope,
    int? CourseId,
    string? CourseCode,
    StepStatus Status,
    bool IsLate,
    /// Role code (Role.Name) whose users may be assigned / complete it; null = system step.
    string? ResponsibleRole,
    bool IsReportedToAria,
    int? AssigneeUserId,
    string? AssigneeName,
    DateOnly? DueDate,
    DateTime? CompletedAt,
    string? CompletedByName,
    /// Opaque base64 rowversion; send it back with the form save (409 ConcurrencyConflict when the row changed meanwhile).
    string Version);

public record PatientSummaryDto(int Id, string BirthNumber, string LastName, string FirstName, string Version);

public record SeriesDetailDto(
    int Id,
    int Number,
    string Code,
    string? LegacyCode,
    PatientSummaryDto Patient,
    DateOnly? CtSimulationDate,
    DateOnly? ContouringDate,
    DateOnly? RecordAndVerifyDate,
    DateOnly? StartDate,
    int? DaysToStart,
    bool IsArchived,
    string? Note,
    WorkflowStep? CurrentStep,
    SeriesHighlightsDto Highlights,
    IReadOnlyList<CourseDto> Courses,
    IReadOnlyList<StepDto> Steps,
    IReadOnlyList<SeriesDataIssueDto> DataIssues,
    /// Opaque base64 rowversion; send it back with the form save (409 ConcurrencyConflict when the row changed meanwhile).
    string Version);

public record SeriesDataIssueDto(int Id, string EntityType, int EntityId, string Rule, string Detail, DataIssueStatus Status);

/// <summary>Start date is editable; RecordAndVerifyDate is always derived. Null fields are cleared.</summary>
public record UpdateSeriesRequest(
    DateOnly? CtSimulationDate,
    DateOnly? ContouringDate,
    DateOnly? StartDate,
    string? Note,
    string? Reason,
    /// The series' `version` from when the form was opened (required; 409 ConcurrencyConflict when it changed).
    string Version);

public record ArchiveSeriesRequest(bool IsArchived, string? Reason, string Version);

/// <summary>Body of the soft-delete endpoints; <c>reason</c> is mandatory (1–500 characters).</summary>
public record DeleteRequest(string? Reason);

/// <summary>A soft-deleted series for the admin "Smazané série" list.</summary>
public record DeletedSeriesDto(
    int Id,
    string Code,
    int PatientId,
    string BirthNumber,
    string LastName,
    string FirstName,
    bool PatientDeleted,
    DateTime? DeletedAt,
    string? DeletedBy,
    string? Reason);

/// <summary>Number null → next free number; a higher unused number is allowed.</summary>
public record CreateCourseRequest(int? Number, int? SiteId, int? TechniqueId, int? MachineId, string? Note);

public record UpdateCourseRequest(
    int? SiteId,
    int? TechniqueId,
    int? MachineId,
    bool IsPlanned,
    bool IsVerified,
    bool IsActive,
    string? Note,
    string? Reason,
    /// The course's `version` from when the form was opened (required; 409 ConcurrencyConflict when it changed).
    string Version);

public record EventDto(
    long Id,
    DateTime OccurredAt,
    string Actor,
    string Type,
    string EntityType,
    int EntityId,
    /// Czech one-line summary for the history panel, e.g. "Konturace přiřazena: Novák Jan".
    string Summary,
    IReadOnlyList<FieldChangeDto> Changes,
    string? Reason);

public record FieldChangeDto(string Field, string? Old, string? New);

[System.Text.Json.Serialization.JsonConverter(typeof(System.Text.Json.Serialization.JsonStringEnumConverter<StatisticsGroupBy>))]
public enum StatisticsGroupBy { Machine, Site, Technique, Physician, Physicist }

public record StatisticsRowDto(int? Id, string Label, int SeriesCount, int ActiveSeriesCount, int CourseCount);
