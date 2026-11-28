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

/// <summary>Default until lane D merges: does nothing.</summary>
public sealed class NoOpWorkflowNotifier : IWorkflowNotifier
{
    public Task StepAssignedAsync(StepAssignmentNotice notice, CancellationToken ct = default) => Task.CompletedTask;
    public Task StepCompletedAsync(StepCompletionNotice notice, CancellationToken ct = default) => Task.CompletedTask;
}
