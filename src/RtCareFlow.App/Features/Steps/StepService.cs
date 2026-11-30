using Microsoft.EntityFrameworkCore;
using RtCareFlow.App.Auth;
using RtCareFlow.App.Data;
using RtCareFlow.App.Domain;
using RtCareFlow.App.Events;
using RtCareFlow.App.Features.SeriesFeature;
using RtCareFlow.App.Features.Shared;
using RtCareFlow.App.Integrations;
using SeriesEntity = RtCareFlow.App.Domain.Series;

namespace RtCareFlow.App.Features.Steps;

/// <summary>
/// Step assign / complete / reopen (rules: CONTRACTS.md § 2). Each call runs in one transaction: state change + event(s),
/// then <see cref="IWorkflowNotifier"/> (needs the saved event id) adds its outbox rows, then commit.
/// </summary>
public sealed class StepService(
    AppDbContext db,
    SeriesService series,
    IWorkflowService workflow,
    IEventLog events,
    IWorkflowNotifier notifier,
    IPermissionService permissions,
    ICurrentActor actor,
    IAppClock clock)
{
    /// <returns>The series id.</returns>
    public async Task<int> AssignAsync(int stepId, AssignStepRequest req, CancellationToken ct = default)
    {
        var seriesId = await SeriesIdOfAsync(stepId, ct);
        await using var tx = await db.BeginOrJoinAsync(ct);
        var s = await series.LoadTrackedAsync(seriesId, ct); // locks the series row; the checks below see the committed state
        var state = s.Steps.Single(x => x.Id == stepId);
        if (state.Status is StepStatus.Done or StepStatus.NotApplicable)
            throw new DomainException(ErrorCodes.StepClosed, "Krok je už uzavřený, nelze ho přiřadit.");
        var assignee = req.AssigneeUserId is { } uid ? await RequireAssigneeAsync(uid, state.Step, ct) : null;
        if (state.AssigneeUserId == req.AssigneeUserId) return seriesId;

        var (evt, notice) = Assign(s, state, assignee, SeriesService.Blank(req.Reason));
        await db.SaveChangesAsync(ct);
        await notifier.StepAssignedAsync(notice with { EventId = evt.Id }, ct);
        await db.SaveChangesAsync(ct);
        if (tx is not null) await tx.CommitAsync(ct);
        return seriesId;
    }

    /// <returns>The series id.</returns>
    public async Task<int> CompleteAsync(int stepId, CompleteStepRequest req, CancellationToken ct = default)
    {
        var seriesId = await SeriesIdOfAsync(stepId, ct);
        await using var tx = await db.BeginOrJoinAsync(ct);
        var s = await series.LoadTrackedAsync(seriesId, ct); // locks the series row; the state check below is on the committed state
        var state = s.Steps.Single(x => x.Id == stepId);
        var def = WorkflowSteps.Get(state.Step);

        await RequireCanCompleteAsync(def, ct);
        if (state.Status != StepStatus.Open)
            throw new DomainException(ErrorCodes.StepNotOpen, $"Krok {def.DisplayName} není aktuální (stav {state.Status}).");

        var now = clock.UtcNow;
        var assignments = new List<(EventRecord Event, StepAssignmentNotice Notice)>();

        // ARIA learns who did Staženo / Lékař / Plánuje only from assignments. Whoever completes such a step without
        // being its assignee (an unassigned step, a kanban drag, a colleague's step) takes it over first, when their
        // role can hold it; an override user of another role (admin) leaves the assignee as it is.
        if (def.IsReportedToAria && actor.UserId is { } me && state.AssigneeUserId != me)
        {
            var self = await db.Users.Include(u => u.Role).FirstOrDefaultAsync(u => u.Id == me && u.IsActive, ct);
            if (self is not null && self.Role.Name == def.ResponsibleRole)
                assignments.Add(Assign(s, state, self, "Převzato při dokončení kroku"));
        }

        state.Status = StepStatus.Done;
        state.CompletedAt = now;
        state.CompletedByUserId = actor.UserId;
        state.UpdatedAt = now;

        if (state.Step == WorkflowStep.Verification && state.CourseId is { } courseId)
        {
            var course = s.Courses.Single(c => c.Id == courseId);
            if (!course.IsVerified) MarkCourse(s, course, "isVerified", () => course.IsVerified = true);
        }
        if (state.Step == WorkflowStep.Planning)
        {
            foreach (var course in s.Courses.Where(c => c.IsActive && !c.IsPlanned))
                MarkCourse(s, course, "isPlanned", () => course.IsPlanned = true);
        }

        workflow.Recalculate(s);

        // The step(s) that just opened: the lowest-order Open level (Verification can open once per course).
        var opened = s.Steps.Where(x => x.Status == StepStatus.Open).ToList();
        var nextOrder = opened.Count == 0 ? (int?)null : opened.Min(x => WorkflowSteps.Get(x.Step).Order);
        var nextStates = opened.Where(x => WorkflowSteps.Get(x.Step).Order == nextOrder && x.Step != state.Step).ToList();
        var nextStep = nextStates.FirstOrDefault()?.Step;

        User? nextAssignee = null;
        if (req.NextAssigneeUserId is { } nextUid)
        {
            if (nextStep is null)
                throw new DomainException(ErrorCodes.StepNotOpen, "Žádný další krok k přiřazení.");
            nextAssignee = await RequireAssigneeAsync(nextUid, nextStep.Value, ct);
        }

        var completed = events.Append(EventTypes.StepCompleted, nameof(WorkflowStepState), state.Id, s.Id, s.PatientId,
            data: new
            {
                step = state.Step,
                courseId = state.CourseId,
                completedByUserId = actor.UserId,
                nextStep,
                nextAssigneeUserId = nextAssignee?.Id,
            },
            reason: SeriesService.Blank(req.Reason));

        if (nextAssignee is not null)
        {
            foreach (var next in nextStates.Where(x => x.AssigneeUserId != nextAssignee.Id))
                assignments.Add(Assign(s, next, nextAssignee, null));
        }

        await db.SaveChangesAsync(ct);
        await notifier.StepCompletedAsync(new StepCompletionNotice(completed.Id, s.Id, state.Id, state.Step, actor.UserId,
            nextStep, nextAssignee?.Id, completed.OccurredAt), ct);
        foreach (var (evt, notice) in assignments)
            await notifier.StepAssignedAsync(notice with { EventId = evt.Id }, ct);
        await db.SaveChangesAsync(ct);
        if (tx is not null) await tx.CommitAsync(ct);
        return seriesId;
    }

    public const int MaxReasonLength = 500;

    /// <summary>
    /// Undoes a completion (a mistaken "Hotovo"): only the last done step of the series (highest order; with
    /// Verification, any done course of that level) goes back. It becomes Open again, the steps opened after it go back
    /// to Pending with their assignees, its completion is cleared (the event keeps it) and the course flag the
    /// completion set is cleared. Nothing goes to ARIA: ARIA only hears about assignments, and those don't change.
    /// </summary>
    /// <returns>The series id.</returns>
    public async Task<int> ReopenAsync(int stepId, ReopenStepRequest req, CancellationToken ct = default)
    {
        var reason = SeriesService.Blank(req.Reason)
                     ?? throw new DomainException(ErrorCodes.Validation, "Napište důvod, proč krok vracíte.");
        if (reason.Length > MaxReasonLength)
            throw new DomainException(ErrorCodes.Validation, $"Důvod může mít nejvýš {MaxReasonLength} znaků.");

        var seriesId = await SeriesIdOfAsync(stepId, ct);
        await using var tx = await db.BeginOrJoinAsync(ct);
        var s = await series.LoadTrackedAsync(seriesId, ct); // locks the series row; the checks below see the committed state
        var state = s.Steps.Single(x => x.Id == stepId);
        var def = WorkflowSteps.Get(state.Step);

        if (def.ResponsibleRole is null)
            throw new DomainException(ErrorCodes.StepNotReopenable, $"Krok {def.DisplayName} vede systém, vrátit ho nelze.");
        await RequireCanCompleteAsync(def, ct, "vrátit");
        if (state.Status != StepStatus.Done)
            throw new DomainException(ErrorCodes.StepNotDone, $"Krok {StepName(s, state)} není hotový, není co vracet.");
        var later = s.Steps
            .Where(x => x.Status == StepStatus.Done && WorkflowSteps.Get(x.Step).Order > def.Order)
            .OrderByDescending(x => WorkflowSteps.Get(x.Step).Order)
            .FirstOrDefault();
        if (later is not null)
            throw new DomainException(ErrorCodes.StepNotLastDone,
                $"Vrátit jde jen poslední hotový krok. Nejdřív vraťte krok {StepName(s, later)}.");

        var now = clock.UtcNow;
        var previousCompletedAt = state.CompletedAt;
        var previousCompletedBy = state.CompletedByUserId;
        var openBefore = s.Steps.Where(x => x.Status == StepStatus.Open).ToList();

        // Recalculate decides between Open and Pending (Pending only when odd legacy data has an earlier step unfinished).
        state.Status = StepStatus.Pending;
        state.CompletedAt = null;
        state.CompletedByUserId = null;
        state.CompletedBy = null;
        state.UpdatedAt = now;

        if (state.Step == WorkflowStep.Verification && state.CourseId is { } courseId)
        {
            var course = s.Courses.Single(c => c.Id == courseId);
            if (course.IsVerified) MarkCourse(s, course, "isVerified", () => course.IsVerified = false, undo: true);
        }
        if (state.Step == WorkflowStep.Planning)
        {
            foreach (var course in s.Courses.Where(c => c.IsActive && c.IsPlanned))
                MarkCourse(s, course, "isPlanned", () => course.IsPlanned = false, undo: true);
        }

        workflow.Recalculate(s);

        var backToPending = openBefore.Where(x => x.Status == StepStatus.Pending).ToList();
        foreach (var x in backToPending) x.UpdatedAt = now;

        events.Append(EventTypes.StepReopened, nameof(WorkflowStepState), state.Id, s.Id, s.PatientId,
            data: new
            {
                step = state.Step,
                courseId = state.CourseId,
                previousCompletedAt,
                previousCompletedByUserId = previousCompletedBy,
                pendingSteps = backToPending.Select(x => new { step = x.Step, courseId = x.CourseId }).ToList(),
            },
            reason: reason);

        await db.SaveChangesAsync(ct);
        if (tx is not null) await tx.CommitAsync(ct);
        return seriesId;
    }

    /// <summary>"Ověření (QA) C1.2" for a course step, else the step name.</summary>
    private static string StepName(SeriesEntity s, WorkflowStepState x)
    {
        var name = WorkflowSteps.Get(x.Step).DisplayName;
        var course = x.CourseId is { } id ? s.Courses.FirstOrDefault(c => c.Id == id) : null;
        return course is null ? name : $"{name} C{s.Number}.{course.Number}";
    }

    private (EventRecord Event, StepAssignmentNotice Notice) Assign(SeriesEntity s, WorkflowStepState state, User? assignee, string? reason)
    {
        var previous = state.AssigneeUserId;
        state.AssigneeUserId = assignee?.Id;
        state.UpdatedAt = clock.UtcNow;
        var evt = events.Append(EventTypes.StepAssigned, nameof(WorkflowStepState), state.Id, s.Id, s.PatientId,
            data: new
            {
                step = state.Step,
                courseId = state.CourseId,
                previousAssigneeUserId = previous,
                assigneeUserId = assignee?.Id,
                assigneeName = assignee?.DisplayName,
            },
            reason: reason);
        return (evt, new StepAssignmentNotice(0, s.Id, state.Id, state.Step, previous, assignee?.Id, evt.OccurredAt));
    }

    private void MarkCourse(SeriesEntity s, Course course, string field, Action apply, bool undo = false)
    {
        apply();
        course.UpdatedAt = clock.UtcNow;
        events.Append(EventTypes.CourseUpdated, nameof(Course), course.Id, s.Id, s.PatientId,
            changes: [new FieldChange(field, undo, !undo)]);
    }

    private async Task RequireCanCompleteAsync(WorkflowStepDefinition def, CancellationToken ct, string verb = "dokončit")
    {
        var userId = actor.UserId ?? throw new DomainException(ErrorCodes.Forbidden, "Nepřihlášený uživatel.");
        if (await permissions.HasAsync(userId, Permissions.StepOverride, ct)) return;
        var role = await db.Users.Where(u => u.Id == userId).Select(u => u.Role.Name).FirstAsync(ct);
        if (def.ResponsibleRole is null || def.ResponsibleRole != role)
            throw new DomainException(ErrorCodes.Forbidden,
                $"Krok {def.DisplayName} může {verb} jen role {def.ResponsibleRole ?? "systém"} (nebo s oprávněním step.override).");
    }

    private async Task<User> RequireAssigneeAsync(int userId, WorkflowStep step, CancellationToken ct)
    {
        var user = await db.Users.Include(u => u.Role).FirstOrDefaultAsync(u => u.Id == userId && u.IsActive, ct)
                   ?? throw new DomainException(ErrorCodes.InvalidReference, "Pracovník neexistuje nebo není aktivní.");
        var def = WorkflowSteps.Get(step);
        if (def.ResponsibleRole is null || user.Role.Name != def.ResponsibleRole)
            throw new DomainException(ErrorCodes.RoleMismatch,
                $"{user.DisplayName} ({user.Role.DisplayName}) nemůže převzít krok {def.DisplayName}.");
        return user;
    }

    private async Task<int> SeriesIdOfAsync(int stepId, CancellationToken ct) =>
        await db.StepStates.Where(x => x.Id == stepId).Select(x => (int?)x.SeriesId).FirstOrDefaultAsync(ct)
        ?? throw ErrorCodes.NotFoundError("Krok");
}
