using Microsoft.AspNetCore.Identity;

namespace RtCareFlow.App.Domain;

// Entity shapes are a contract (docs/CONTRACTS.md). Lane A owns them; other lanes request changes.

public class Patient
{
    public int Id { get; set; }
    /// <summary>Czech birth number (rodné číslo), 9–10 digits without slash. Unique.</summary>
    public string BirthNumber { get; set; } = "";
    public string LastName { get; set; } = "";
    public string FirstName { get; set; } = "";
    /// <summary>Soft delete (admin only, only without live series). A deleted patient frees its birth number.</summary>
    public bool IsDeleted { get; set; }
    public DateTime CreatedAt { get; set; }
    public DateTime? UpdatedAt { get; set; }
    public int? LegacyId { get; set; }
    /// <summary>SQL Server <c>rowversion</c>: optimistic concurrency token. The API exposes it as the opaque base64 <c>version</c>.</summary>
    public byte[] RowVersion { get; set; } = [];

    public List<Series> Series { get; set; } = [];
}

public class Series
{
    public int Id { get; set; }
    public int PatientId { get; set; }
    public Patient Patient { get; set; } = null!;

    /// <summary>Series number; display code is C{Number}. ≥ 1.</summary>
    public int Number { get; set; }
    /// <summary>Original Access name (e.g. "C2") for migrated rows; null for new rows.</summary>
    public string? LegacyCode { get; set; }

    public DateOnly? CtSimulationDate { get; set; }
    /// <summary>Planned contouring date ("Zakreslení").</summary>
    public DateOnly? ContouringDate { get; set; }
    /// <summary>Derived: previous working day before StartDate (Czech holidays). Stored for querying.</summary>
    public DateOnly? RecordAndVerifyDate { get; set; }
    public DateOnly? StartDate { get; set; }

    public bool IsArchived { get; set; }
    public bool IsDeleted { get; set; }
    public string? Note { get; set; }

    /// <summary>True while an open DataIssue concerns this row; excludes it from the unique number index.</summary>
    public bool HasOpenDataIssue { get; set; }

    public DateTime CreatedAt { get; set; }
    public DateTime? UpdatedAt { get; set; }
    public int? LegacyId { get; set; }
    /// <summary>SQL Server <c>rowversion</c>: optimistic concurrency token. The API exposes it as the opaque base64 <c>version</c>.</summary>
    public byte[] RowVersion { get; set; } = [];

    public List<Course> Courses { get; set; } = [];
    public List<WorkflowStepState> Steps { get; set; } = [];

    public string Code => $"C{Number}";
}

public class Course
{
    public int Id { get; set; }
    public int SeriesId { get; set; }
    public Series Series { get; set; } = null!;

    /// <summary>Course number within the series; display code is C{Series.Number}.{Number}. ≥ 1.</summary>
    public int Number { get; set; }
    /// <summary>Original Access name (e.g. "C2.1") for migrated rows.</summary>
    public string? LegacyCode { get; set; }

    public int? SiteId { get; set; }
    public Site? Site { get; set; }
    public int? TechniqueId { get; set; }
    public Technique? Technique { get; set; }
    public int? MachineId { get; set; }
    public Machine? Machine { get; set; }

    public bool IsPlanned { get; set; }
    public bool IsVerified { get; set; }
    public bool IsActive { get; set; } = true;
    public string? Note { get; set; }

    public bool HasOpenDataIssue { get; set; }

    public DateTime CreatedAt { get; set; }
    public DateTime? UpdatedAt { get; set; }
    public int? LegacyId { get; set; }
    /// <summary>SQL Server <c>rowversion</c>: optimistic concurrency token. The API exposes it as the opaque base64 <c>version</c>.</summary>
    public byte[] RowVersion { get; set; } = [];
}

public class Site
{
    public int Id { get; set; }
    public string Name { get; set; } = "";
    public string? Note { get; set; }
    public string? ExternalId { get; set; }
    public bool IsActive { get; set; } = true;
    public DateTime CreatedAt { get; set; }
    public DateTime? UpdatedAt { get; set; }
    public int? LegacyId { get; set; }
}

public class Technique
{
    public int Id { get; set; }
    public string Name { get; set; } = "";
    public string? Note { get; set; }
    public string? ExternalId { get; set; }
    /// <summary>Working days needed for planning after contouring.</summary>
    public int? PlanningDays { get; set; }
    /// <summary>True → the Verification (dosimetric QA) step applies to courses with this technique.</summary>
    public bool RequiresVerification { get; set; }
    public bool IsActive { get; set; } = true;
    public DateTime CreatedAt { get; set; }
    public DateTime? UpdatedAt { get; set; }
    public int? LegacyId { get; set; }
}

public class Machine
{
    public int Id { get; set; }
    /// <summary>E.g. "LU1". Not unique: an inactive and an active machine may share it (two "LU2" in the pack).</summary>
    public string Name { get; set; } = "";
    public string? Note { get; set; }
    /// <summary>ARIA machine id, e.g. "TrueBeam_LU1" (PatientActivity.MachineId); the LU dashboard matches on it.</summary>
    public string? ExternalId { get; set; }
    public bool IsActive { get; set; } = true;
    public DateTime CreatedAt { get; set; }
    public DateTime? UpdatedAt { get; set; }
    public int? LegacyId { get; set; }
}

/// <summary>
/// One table for every person: legacy physicians/physicists (often without a login) and app users.
/// UserName/PasswordHash are null for people who cannot log in.
/// </summary>
public class User : IdentityUser<int>
{
    public string FirstName { get; set; } = "";
    public string LastName { get; set; } = "";
    /// <summary>ARIA (or AD) identifier, sent to ARIA as DoctorId.</summary>
    public string? ExternalId { get; set; }
    public int RoleId { get; set; }
    public Role Role { get; set; } = null!;
    public bool IsActive { get; set; } = true;
    /// <summary>
    /// Set for the seeded admin and whenever an admin sets or resets the password; the API refuses everything except
    /// the password change and logout until the person has chosen their own password.
    /// </summary>
    public bool MustChangePassword { get; set; }
    /// <summary>Preferred series view: "overview" | "classic" | "kanban".</summary>
    public string? PreferredView { get; set; }
    /// <summary>Where hand-overs and missed deadlines go: bell, e-mail or both (default).</summary>
    public NotificationChannel NotificationChannel { get; set; } = NotificationChannel.Both;
    public DateTime CreatedAt { get; set; }
    public DateTime? UpdatedAt { get; set; }
    /// <summary>Legacy Uzivatel/Lekar/Fyzik id with its source table, e.g. "Fyzik:30", "Lekar:7".</summary>
    public string? LegacyKey { get; set; }

    public string DisplayName => $"{LastName} {FirstName}".Trim();
}

public class Role
{
    public int Id { get; set; }
    /// <summary>Stable code: "Physician", "MedicalPhysicist", "Admin" for seed roles; free for new roles.</summary>
    public string Name { get; set; } = "";
    /// <summary>Czech UI label, e.g. "Lékař".</summary>
    public string DisplayName { get; set; } = "";
    public string? Description { get; set; }
    public bool IsSystem { get; set; }
    public List<RolePermission> Permissions { get; set; } = [];
}

public class RolePermission
{
    public int RoleId { get; set; }
    /// <summary>A constant from Auth/Permissions.cs, e.g. "series.read".</summary>
    public string Permission { get; set; } = "";
}

public class WorkflowStepDefinition
{
    public WorkflowStep Step { get; set; }
    public int Order { get; set; }
    /// <summary>Czech UI label, e.g. "Konturace".</summary>
    public string DisplayName { get; set; } = "";
    /// <summary>One-letter code for the step strip (S, K, P, O, V …).</summary>
    public string ShortCode { get; set; } = "";
    /// <summary>Role code (Role.Name) responsible for the step; null = system step.</summary>
    public string? ResponsibleRole { get; set; }
    public StepScope Scope { get; set; }
    /// <summary>Assignee changes are reported to ARIA.</summary>
    public bool IsReportedToAria { get; set; }
    public DeadlineRule DeadlineRule { get; set; }
}

/// <summary>State of one step for one series (Scope=Series) or one course (Scope=Course).</summary>
public class WorkflowStepState
{
    public int Id { get; set; }
    public int SeriesId { get; set; }
    public Series Series { get; set; } = null!;
    public int? CourseId { get; set; }
    public Course? Course { get; set; }
    public WorkflowStep Step { get; set; }
    public StepStatus Status { get; set; }
    public int? AssigneeUserId { get; set; }
    public User? Assignee { get; set; }
    public DateOnly? DueDate { get; set; }
    public DateTime? CompletedAt { get; set; }
    public int? CompletedByUserId { get; set; }
    public User? CompletedBy { get; set; }
    public DateTime? UpdatedAt { get; set; }
    /// <summary>SQL Server <c>rowversion</c>: optimistic concurrency token. The API exposes it as the opaque base64 <c>version</c>.</summary>
    public byte[] RowVersion { get; set; } = [];
}

public class IntakeRecord
{
    public int Id { get; set; }
    public IntakeSource Source { get; set; }
    /// <summary>Calling system name (API key owner) or "csv-folder".</summary>
    public string SourceSystem { get; set; } = "";
    /// <summary>X-Request-Id header or the CSV file name.</summary>
    public string? RequestId { get; set; }
    public int? BatchId { get; set; }
    public IntakeBatch? Batch { get; set; }
    /// <summary>SHA-256 of normalised (BirthNumber, CourseCode, CtSimulationDate). Unique → idempotency.</summary>
    public string IdempotencyKey { get; set; } = "";
    public DateTime ReceivedAt { get; set; }

    public string BirthNumber { get; set; } = "";
    public string LastName { get; set; } = "";
    public string FirstName { get; set; } = "";
    /// <summary>As sent, e.g. "C2.1".</summary>
    public string CourseCode { get; set; } = "";
    public DateOnly CtSimulationDate { get; set; }

    public IntakeStatus Status { get; set; }
    public IntakeProposal Proposal { get; set; }
    public string? Error { get; set; }
    public DateTime? ResolvedAt { get; set; }
    public int? ResolvedByUserId { get; set; }
    public int? PatientId { get; set; }
    public int? SeriesId { get; set; }
}

/// <summary>One CSV file: picked up from the intake folder, or uploaded by a user on the Import page.</summary>
public class IntakeBatch
{
    public int Id { get; set; }
    /// <summary>The original file name.</summary>
    public string FileName { get; set; } = "";
    /// <summary><see cref="IntakeSource.CsvFolder"/> or <see cref="IntakeSource.Upload"/>.</summary>
    public IntakeSource Source { get; set; } = IntakeSource.CsvFolder;
    /// <summary>Who uploaded the file; null for the folder watcher.</summary>
    public int? UploadedByUserId { get; set; }
    public User? UploadedBy { get; set; }
    public DateTime ReceivedAt { get; set; }
    public IntakeBatchStatus Status { get; set; }
    public int RowsRead { get; set; }
    public int RowsAccepted { get; set; }
    public string? Error { get; set; }
}

/// <summary>Append-only audit/event log. Never updated or deleted.</summary>
public class EventRecord
{
    public long Id { get; set; }
    public DateTime OccurredAt { get; set; }
    /// <summary>Acting user; null for system actors.</summary>
    public int? UserId { get; set; }
    /// <summary>User display name or "system:intake", "system:migration" …</summary>
    public string Actor { get; set; } = "";
    /// <summary>A constant from Events/EventTypes.cs.</summary>
    public string Type { get; set; } = "";
    public string EntityType { get; set; } = "";
    public int EntityId { get; set; }
    /// <summary>Denormalised for the series history query.</summary>
    public int? SeriesId { get; set; }
    public int? PatientId { get; set; }
    /// <summary>JSON: { "changes": [{ "field", "old", "new" }], …type-specific fields }.</summary>
    public string Payload { get; set; } = "{}";
    public string? Reason { get; set; }
}

public class OutboxMessage
{
    public long Id { get; set; }
    public OutboxChannel Channel { get; set; }
    /// <summary>E.g. "AssignmentNotice".</summary>
    public string MessageType { get; set; } = "";
    /// <summary>JSON of the channel-specific message (see CONTRACTS.md).</summary>
    public string Payload { get; set; } = "{}";
    public OutboxStatus Status { get; set; }
    public int Attempts { get; set; }
    public DateTime CreatedAt { get; set; }
    public DateTime? NextAttemptAt { get; set; }
    public DateTime? SentAt { get; set; }
    public string? LastError { get; set; }
    public int? SeriesId { get; set; }
    /// <summary>EventRecord that caused this message.</summary>
    public long? EventId { get; set; }
}

/// <summary>An in-app notification for one user (hand-over of a step, missed deadline). Never holds a birth number.</summary>
public class Notification
{
    public long Id { get; set; }
    /// <summary>Recipient.</summary>
    public int UserId { get; set; }
    public User User { get; set; } = null!;
    /// <summary>A constant from Integrations/NotificationTypes: "StepHandover" | "DeadlineMissed" | "MachineChanged".</summary>
    public string Type { get; set; } = "";
    /// <summary>Czech one-line title shown in the notification list.</summary>
    public string Title { get; set; } = "";
    /// <summary>Czech message text.</summary>
    public string Body { get; set; } = "";
    public int? SeriesId { get; set; }
    public int? StepStateId { get; set; }
    /// <summary>EventRecord that caused this notification (null for the deadline job).</summary>
    public long? EventId { get; set; }
    /// <summary>Creates a notification only once (hand-over per step and assignee; deadline per step and day).</summary>
    public string DedupeKey { get; set; } = "";
    public DateTime CreatedAt { get; set; }
    /// <summary>When the recipient marked it as read; null = unread.</summary>
    public DateTime? ReadAt { get; set; }
}

public class DataIssue
{
    public int Id { get; set; }
    /// <summary>"Patient" | "Series" | "Course" | "User" …</summary>
    public string EntityType { get; set; } = "";
    public int EntityId { get; set; }
    /// <summary>A constant from Legacy/DataIssueRules.cs, e.g. "DuplicateCourseNumber".</summary>
    public string Rule { get; set; } = "";
    public string Detail { get; set; } = "";
    public DataIssueStatus Status { get; set; }
    public DateTime CreatedAt { get; set; }
    public DateTime? ResolvedAt { get; set; }
    public int? ResolvedByUserId { get; set; }
    public string? ResolutionNote { get; set; }
}

/// <summary>Result of one legacy import run (the migration report).</summary>
public class LegacyImportRun
{
    public int Id { get; set; }
    public DateTime StartedAt { get; set; }
    public DateTime? FinishedAt { get; set; }
    public bool Succeeded { get; set; }
    /// <summary>JSON of MigrationReportDto.</summary>
    public string Report { get; set; } = "{}";
}

public class PilotSyncRun
{
    public int Id { get; set; }
    public DateTime StartedAt { get; set; }
    public DateTime FinishedAt { get; set; }
    public string SourceHash { get; set; } = "";
    public int SeriesRead { get; set; }
    public int CoursesRead { get; set; }
    public int Created { get; set; }
    public int Updated { get; set; }
    public int Deleted { get; set; }
    public int Issues { get; set; }
}
