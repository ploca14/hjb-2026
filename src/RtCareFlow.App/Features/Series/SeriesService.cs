using Microsoft.EntityFrameworkCore;
using RtCareFlow.App.Data;
using RtCareFlow.App.Domain;
using RtCareFlow.App.Events;
using RtCareFlow.App.Features.Patients;
using RtCareFlow.App.Features.Shared;
using RtCareFlow.App.Features.Steps;
using RtCareFlow.App.Integrations;
using SeriesEntity = RtCareFlow.App.Domain.Series;

namespace RtCareFlow.App.Features.SeriesFeature;

/// <summary>
/// Write side of series and courses. Creation goes through <see cref="IWorkflowService"/>; edits recalculate the
/// R&amp;V date, statuses and due dates via <see cref="IWorkflowService.Recalculate"/> and append one event per changed
/// entity in the same SaveChanges/transaction. A course's machine change also tells <see cref="IWorkflowNotifier"/>
/// (same transaction, like a step assignment).
/// </summary>
public sealed class SeriesService(AppDbContext db, IWorkflowService workflow, IEventLog events, IWorkflowNotifier notifier, IAppClock clock)
{
    public async Task<int> CreateSeriesAsync(int patientId, CreateSeriesRequest req, CancellationToken ct = default)
    {
        if (!await db.Patients.AnyAsync(p => p.Id == patientId && !p.IsDeleted, ct)) throw ErrorCodes.NotFoundError("Pacient");
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        var series = await workflow.CreateSeriesAsync(patientId,
            new NewSeries(req.Number, req.CtSimulationDate, req.ContouringDate, req.StartDate, Blank(req.Note)), ct);
        await tx.CommitAsync(ct);
        return series.Id;
    }

    public async Task UpdateSeriesAsync(int id, UpdateSeriesRequest req, CancellationToken ct = default)
    {
        // One transaction with the series row locked: the split-query load and Recalculate see one consistent state.
        await using var tx = await db.BeginOrJoinAsync(ct);
        var s = await LoadTrackedAsync(id, ct);
        await RowVersions.RequireAsync(db, s, x => x.RowVersion, req.Version, nameof(SeriesEntity), s.Id, ct); // before the no-op return
        var changes = new List<FieldChange>();
        Set(changes, "ctSimulationDate", s.CtSimulationDate, req.CtSimulationDate, v => s.CtSimulationDate = v);
        Set(changes, "contouringDate", s.ContouringDate, req.ContouringDate, v => s.ContouringDate = v);
        Set(changes, "startDate", s.StartDate, req.StartDate, v => s.StartDate = v);
        Set(changes, "note", s.Note, Blank(req.Note), v => s.Note = v);
        if (changes.Count == 0) return;

        // A CT date entered later completes the system step "CT simulace" (it is done when the CT date is known).
        var ctStep = s.Steps.FirstOrDefault(x => x.Step == WorkflowStep.CtSimulation);
        var ctCompleted = false;
        if (s.CtSimulationDate is not null && ctStep is { Status: StepStatus.Open or StepStatus.Pending })
        {
            ctStep.Status = StepStatus.Done;
            ctStep.CompletedAt = clock.UtcNow;
            ctStep.UpdatedAt = clock.UtcNow;
            ctCompleted = true;
        }

        var oldRv = s.RecordAndVerifyDate;
        workflow.Recalculate(s);
        if (oldRv != s.RecordAndVerifyDate) changes.Add(new FieldChange("recordAndVerifyDate", oldRv, s.RecordAndVerifyDate));
        s.UpdatedAt = clock.UtcNow;

        events.Append(EventTypes.SeriesUpdated, nameof(SeriesEntity), s.Id, s.Id, s.PatientId, changes: changes, reason: Blank(req.Reason));
        if (ctCompleted)
        {
            var next = s.Steps.Where(x => x.Status == StepStatus.Open).OrderBy(x => WorkflowSteps.Get(x.Step).Order).FirstOrDefault();
            events.Append(EventTypes.StepCompleted, nameof(WorkflowStepState), ctStep!.Id, s.Id, s.PatientId,
                data: new { step = WorkflowStep.CtSimulation, courseId = (int?)null, completedByUserId = (int?)null, nextStep = next?.Step, nextAssigneeUserId = (int?)null },
                reason: "Zadáno datum CT simulace");
        }
        await db.SaveChangesAsync(ct);
        if (tx is not null) await tx.CommitAsync(ct);
    }

    public async Task ArchiveAsync(int id, ArchiveSeriesRequest req, CancellationToken ct = default)
    {
        await using var tx = await db.BeginOrJoinAsync(ct);
        await LockSeriesAsync(id, ct);
        var s = await db.Series.FirstOrDefaultAsync(x => x.Id == id && !x.IsDeleted, ct) ?? throw ErrorCodes.NotFoundError("Série");
        await RowVersions.RequireAsync(db, s, x => x.RowVersion, req.Version, nameof(SeriesEntity), s.Id, ct); // before the no-op return
        if (s.IsArchived == req.IsArchived) return;
        // AC-WF-08: like Access, a series without its physician (Konturace) or planning physicist (Plánování) is not archived.
        // Only archiving is checked; a series in the archive can always come back.
        if (req.IsArchived && !await HasContouringAndPlanningAssigneesAsync(s.Id, ct))
            throw new DomainException(ArchiveMissingPeople, ArchiveMissingPeopleMessage);
        s.IsArchived = req.IsArchived;
        s.UpdatedAt = clock.UtcNow;
        events.Append(req.IsArchived ? EventTypes.SeriesArchived : EventTypes.SeriesUnarchived, nameof(SeriesEntity), s.Id, s.Id,
            s.PatientId, changes: [new FieldChange("isArchived", !req.IsArchived, req.IsArchived)], reason: Blank(req.Reason));
        await db.SaveChangesAsync(ct);
        if (tx is not null) await tx.CommitAsync(ct);
    }

    /// <summary>Soft delete through the workflow service (<c>series.delete</c>); the reason is mandatory.</summary>
    public Task DeleteAsync(int id, DeleteRequest req, CancellationToken ct = default) =>
        workflow.DeleteSeriesAsync(id, SeriesService.RequireReason(req.Reason), ct);

    /// <summary>Brings a deleted series back (and its patient, when that was deleted too).</summary>
    public Task RestoreAsync(int id, CancellationToken ct = default) => workflow.RestoreSeriesAsync(id, ct);

    public const string ArchiveMissingPeople = "ArchiveMissingPeople";
    /// <summary>The wording of the original Access app (also in web/src/features/detail/SeriesHeader.tsx).</summary>
    public const string ArchiveMissingPeopleMessage = "Pacienta nelze archivovat, není vyplněný lékař nebo plánující fyzik!";

    private async Task<bool> HasContouringAndPlanningAssigneesAsync(int seriesId, CancellationToken ct)
    {
        var assigned = await db.StepStates
            .Where(x => x.SeriesId == seriesId && x.CourseId == null && x.AssigneeUserId != null
                        && (x.Step == WorkflowStep.Contouring || x.Step == WorkflowStep.Planning))
            .Select(x => x.Step).Distinct().ToListAsync(ct);
        return assigned.Count == 2;
    }

    public async Task AddCourseAsync(int seriesId, CreateCourseRequest req, CancellationToken ct = default)
    {
        if (!await db.Series.AnyAsync(s => s.Id == seriesId && !s.IsDeleted, ct)) throw ErrorCodes.NotFoundError("Série");
        await ValidateLookupsAsync(req.SiteId, req.TechniqueId, req.MachineId, ct);
        await using var tx = await db.BeginOrJoinAsync(ct);
        await LockSeriesAsync(seriesId, ct);
        await workflow.AddCourseAsync(seriesId, new NewCourse(req.Number, req.SiteId, req.TechniqueId, req.MachineId, Blank(req.Note)), ct);
        if (tx is not null) await tx.CommitAsync(ct);
    }

    /// <returns>The series id (the endpoint returns the series detail).</returns>
    public async Task<int> UpdateCourseAsync(int courseId, UpdateCourseRequest req, CancellationToken ct = default)
    {
        var seriesId = await db.Courses.Where(c => c.Id == courseId).Select(c => (int?)c.SeriesId).FirstOrDefaultAsync(ct)
                       ?? throw ErrorCodes.NotFoundError("Kurz");
        await ValidateLookupsAsync(req.SiteId, req.TechniqueId, req.MachineId, ct);
        await using var tx = await db.BeginOrJoinAsync(ct);
        var s = await LoadTrackedAsync(seriesId, ct);
        var c = s.Courses.Single(x => x.Id == courseId);
        await RowVersions.RequireAsync(db, c, x => x.RowVersion, req.Version, nameof(Course), c.Id, ct); // before the no-op return

        // AC-WF-12: "ověřeno" only makes sense for a technique that requires verification. Newly setting it, or
        // switching to such a technique while it is set, is refused; an old inconsistent row can still be edited otherwise.
        if (req.IsVerified && (!c.IsVerified || req.TechniqueId != c.TechniqueId)
            && !(req.TechniqueId is { } tid && await db.Techniques.AnyAsync(t => t.Id == tid && t.RequiresVerification, ct)))
            throw new DomainException(ErrorCodes.Validation, "Ověření lze označit jen u techniky, která ověření vyžaduje.");

        var changes = new List<FieldChange>();
        Set(changes, "siteId", c.SiteId, req.SiteId, v => c.SiteId = v);
        Set(changes, "techniqueId", c.TechniqueId, req.TechniqueId, v =>
        {
            c.TechniqueId = v;
            c.Technique = v is null ? null : db.Techniques.Find(v.Value);
        });
        Set(changes, "machineId", c.MachineId, req.MachineId, v => c.MachineId = v);
        Set(changes, "isPlanned", c.IsPlanned, req.IsPlanned, v => c.IsPlanned = v);
        Set(changes, "isVerified", c.IsVerified, req.IsVerified, v => c.IsVerified = v);
        Set(changes, "isActive", c.IsActive, req.IsActive, v => c.IsActive = v);
        Set(changes, "note", c.Note, Blank(req.Note), v => c.Note = v);
        if (changes.Count == 0) return seriesId;

        await SaveCourseChangesAsync(s, c, changes, Blank(req.Reason), ct);
        if (tx is not null) await tx.CommitAsync(ct);
        return seriesId;
    }

    public async Task ApplyMachineMoveAsync(int seriesId, int courseId, int fromMachineId, int toMachineId, string reason, CancellationToken ct)
    {
        if (db.Database.CurrentTransaction is null) throw new InvalidOperationException("Applying a machine move requires the preview transaction.");
        var series = await LoadTrackedAsync(seriesId, ct);
        var course = series.Courses.FirstOrDefault(c => c.Id == courseId);
        if (course is null || !course.IsActive || course.IsPlanned || course.IsVerified || course.MachineId != fromMachineId)
            throw new DomainException("StaleRebalancePreview", "Kurz se změnil. Zkontrolujte nový návrh.");

        course.MachineId = toMachineId;
        await SaveCourseChangesAsync(series, course, [new FieldChange("machineId", fromMachineId, toMachineId)], reason, ct);
    }

    private async Task SaveCourseChangesAsync(SeriesEntity s, Course c, List<FieldChange> changes, string? reason, CancellationToken ct)
    {
        c.UpdatedAt = clock.UtcNow;
        workflow.Recalculate(s); // technique → Verification applicability and planning due date
        var machine = changes.FirstOrDefault(x => x.Field == "machineId");

        var evt = events.Append(EventTypes.CourseUpdated, nameof(Course), c.Id, s.Id, s.PatientId, changes: changes, reason: reason);
        await db.SaveChangesAsync(ct);
        if (machine is not null)
        {
            await notifier.CourseMachineChangedAsync(new CourseMachineChangeNotice(evt.Id, s.Id, c.Id,
                (int?)machine.Old, (int?)machine.New, evt.UserId, reason, evt.OccurredAt), ct);
            await db.SaveChangesAsync(ct);
        }
    }

    /// <summary>
    /// Takes an update lock on the series row. Every write to a series, its courses or its steps does this first, inside its
    /// transaction, so those writes run one after another and each re-checks its preconditions on the committed state.
    /// </summary>
    public async Task LockSeriesAsync(int id, CancellationToken ct = default)
    {
        if (db.Database.CurrentTransaction is null) throw new InvalidOperationException("Locking a series requires a transaction.");
        await db.Database.SqlQuery<int>($"SELECT [Id] AS [Value] FROM [Series] WITH (UPDLOCK, ROWLOCK) WHERE [Id] = {id}").ToListAsync(ct);
    }

    /// <summary>
    /// A tracked series with everything <see cref="IWorkflowService.Recalculate"/> needs. Locks the series row first, so the
    /// caller must be in a transaction (see <see cref="LockSeriesAsync"/>).
    /// </summary>
    public async Task<SeriesEntity> LoadTrackedAsync(int id, CancellationToken ct = default)
    {
        await LockSeriesAsync(id, ct);
        return await db.Series
                   .Include(s => s.Courses).ThenInclude(c => c.Technique)
                   .Include(s => s.Steps)
                   .AsSplitQuery()
                   .FirstOrDefaultAsync(s => s.Id == id && !s.IsDeleted, ct)
               ?? throw ErrorCodes.NotFoundError("Série");
    }

    private async Task ValidateLookupsAsync(int? siteId, int? techniqueId, int? machineId, CancellationToken ct)
    {
        if (siteId is { } sid && !await db.Sites.AnyAsync(x => x.Id == sid, ct))
            throw new DomainException(ErrorCodes.InvalidReference, "Lokalita neexistuje.");
        if (techniqueId is { } tid && !await db.Techniques.AnyAsync(x => x.Id == tid, ct))
            throw new DomainException(ErrorCodes.InvalidReference, "Technika neexistuje.");
        if (machineId is { } mid && !await db.Machines.AnyAsync(x => x.Id == mid, ct))
            throw new DomainException(ErrorCodes.InvalidReference, "Přístroj neexistuje.");
    }

    /// <summary>Mandatory delete reason: trimmed, 1–500 characters (400 otherwise).</summary>
    internal static string RequireReason(string? reason)
    {
        var r = Blank(reason) ?? throw new DomainException(ErrorCodes.Validation, "Napište důvod smazání.");
        if (r.Length > StepService.MaxReasonLength)
            throw new DomainException(ErrorCodes.Validation, $"Důvod může mít nejvýš {StepService.MaxReasonLength} znaků.");
        return r;
    }

    internal static string? Blank(string? s) => string.IsNullOrWhiteSpace(s) ? null : s.Trim();

    internal static void Set<T>(List<FieldChange> changes, string field, T old, T value, Action<T> apply)
    {
        if (EqualityComparer<T>.Default.Equals(old, value)) return;
        changes.Add(new FieldChange(field, old, value));
        apply(value);
    }
}
