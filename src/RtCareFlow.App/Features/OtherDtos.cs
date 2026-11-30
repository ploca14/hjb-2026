using RtCareFlow.App.Domain;
using RtCareFlow.App.Features.SeriesFeature;

namespace RtCareFlow.App.Features.Patients
{
    public record PatientDto(int Id, string BirthNumber, string LastName, string FirstName, int SeriesCount, string Version);

    public record PatientDetailDto(
        int Id,
        string BirthNumber,
        string LastName,
        string FirstName,
        IReadOnlyList<SeriesListItemDto> Series,
        string Version);

    public record CreatePatientRequest(string BirthNumber, string LastName, string FirstName);

    /// `Version` = the patient's `version` from when the form was opened (required; 409 ConcurrencyConflict when it changed).
    public record UpdatePatientRequest(string LastName, string FirstName, string? Reason, string Version);

    /// <summary>Number null → next free number; a higher unused number is allowed.</summary>
    public record CreateSeriesRequest(
        int? Number,
        DateOnly? CtSimulationDate,
        DateOnly? ContouringDate,
        DateOnly? StartDate,
        string? Note);
}

namespace RtCareFlow.App.Features.Steps
{
    /// <summary>AssigneeUserId null → unassign. The assignee's role must match the step's ResponsibleRole.</summary>
    public record AssignStepRequest(int? AssigneeUserId, string? Reason);

    /// <summary>NextAssigneeUserId → also assigns the step that opens next (hand-over; triggers e-mail + ARIA).</summary>
    public record CompleteStepRequest(int? NextAssigneeUserId, string? Reason);

    /// <summary>Reason is required (max 500 characters); it goes into the StepReopened event and the series history.</summary>
    public record ReopenStepRequest(string Reason);
}

namespace RtCareFlow.App.Features.Lookups
{
    public record LookupsDto(
        IReadOnlyList<LookupItemDto> Sites,
        IReadOnlyList<TechniqueLookupDto> Techniques,
        IReadOnlyList<LookupItemDto> Machines,
        IReadOnlyList<AssignableUserDto> Users,
        IReadOnlyList<StepDefinitionDto> Steps);

    public record LookupItemDto(int Id, string Name, string? Note, bool IsActive);

    public record TechniqueLookupDto(int Id, string Name, string? Note, int? PlanningDays, bool RequiresVerification, bool IsActive);

    /// <summary>Every active person (with or without login) who can be assigned to a step.</summary>
    public record AssignableUserDto(int Id, string DisplayName, string RoleName, string RoleDisplayName, string? ExternalId);

    public record StepDefinitionDto(
        WorkflowStep Step,
        int Order,
        string DisplayName,
        string ShortCode,
        string? ResponsibleRole,
        StepScope Scope,
        bool IsReportedToAria,
        DeadlineRule DeadlineRule);

    /// <summary>A site or machine in Správa → Číselníky, inactive rows included. CourseCount = courses that use it.</summary>
    public record LookupAdminItemDto(int Id, string Name, string? Note, string? ExternalId, bool IsActive, int CourseCount);

    /// <summary>A technique in Správa → Číselníky, inactive rows included. CourseCount = courses that use it.</summary>
    public record TechniqueAdminDto(
        int Id,
        string Name,
        string? Note,
        string? ExternalId,
        int? PlanningDays,
        bool RequiresVerification,
        bool IsActive,
        int CourseCount);

    /// <summary>Create or update a site or machine. ExternalId = its id in ARIA or another external system.</summary>
    public record SaveLookupItemRequest(string Name, string? Note, string? ExternalId, bool IsActive = true);

    /// <summary>Create or update a technique. PlanningDays 0–30 or null.</summary>
    public record SaveTechniqueRequest(
        string Name,
        string? Note,
        string? ExternalId,
        int? PlanningDays,
        bool RequiresVerification,
        bool IsActive = true);
}
