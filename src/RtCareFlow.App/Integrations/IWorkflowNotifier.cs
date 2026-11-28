using RtCareFlow.App.Domain;

namespace RtCareFlow.App.Integrations;

/// <summary>
/// Called by the step service (lane B) whenever an assignment changes or a step completes.
/// Implementations only ADD OutboxMessage / Notification rows to the current AppDbContext (same transaction as
/// the change); background senders deliver the outbox. Lane D owns the implementation.
/// </summary>
public interface IWorkflowNotifier
{
    /// <summary>
    /// The assignee of a step was set or changed. For steps with IsReportedToAria this enqueues the ARIA notice
    /// (API for Contouring/Planning physicians, batch file for physicists – see CONTRACTS.md) and the hand-over
    /// notification + e-mail.
    /// </summary>
    Task StepAssignedAsync(StepAssignmentNotice notice, CancellationToken ct = default);

    /// <summary>A step was completed; the next step's assignee (if any) gets a hand-over notification + e-mail.</summary>
    Task StepCompletedAsync(StepCompletionNotice notice, CancellationToken ct = default);

    /// <summary>
    /// A course's treatment machine changed (moved, set or cleared). The series' planning physicist gets a
    /// "MachineChanged" notification + e-mail. Nothing goes to ARIA: ARIA Access has no request that moves a course or
    /// plan to another machine (CONTRACTS.md § 6).
    /// </summary>
    Task CourseMachineChangedAsync(CourseMachineChangeNotice notice, CancellationToken ct = default);
}

/// <param name="EventId">The EventRecord (StepAssigned) this notice comes from; must be saved already.</param>
public record StepAssignmentNotice(
    long EventId,
    int SeriesId,
    int StepStateId,
    WorkflowStep Step,
    int? PreviousAssigneeUserId,
    int? AssigneeUserId,
    DateTime OccurredAt);

public record StepCompletionNotice(
    long EventId,
    int SeriesId,
    int StepStateId,
    WorkflowStep Step,
    int? CompletedByUserId,
    WorkflowStep? NextStep,
    int? NextAssigneeUserId,
    DateTime OccurredAt);

/// <param name="EventId">The CourseUpdated event this notice comes from; must be saved already.</param>
/// <param name="ChangedByUserId">Who made the change (never notified about it).</param>
public record CourseMachineChangeNotice(
    long EventId,
    int SeriesId,
    int CourseId,
    int? PreviousMachineId,
    int? MachineId,
    int? ChangedByUserId,
    string? Reason,
    DateTime OccurredAt);

/// <summary>Default until lane D merges: does nothing.</summary>
public sealed class NoOpWorkflowNotifier : IWorkflowNotifier
{
    public Task StepAssignedAsync(StepAssignmentNotice notice, CancellationToken ct = default) => Task.CompletedTask;
    public Task StepCompletedAsync(StepCompletionNotice notice, CancellationToken ct = default) => Task.CompletedTask;
    public Task CourseMachineChangedAsync(CourseMachineChangeNotice notice, CancellationToken ct = default) => Task.CompletedTask;
}
