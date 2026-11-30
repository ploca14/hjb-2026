using Microsoft.EntityFrameworkCore;
using RtCareFlow.App.Data;
using RtCareFlow.App.Events;

namespace RtCareFlow.App.Domain;

/// <summary>"Today" for the app: the real date, unless App:Today pins one (tests, or a demo on the September 2026 pack data).</summary>
public interface IAppClock
{
    DateOnly Today { get; }
    DateTime UtcNow { get; }
}

public sealed class AppClock(IConfiguration config, TimeProvider time) : IAppClock
{
    private readonly DateOnly? _today = DateOnly.TryParse(config["App:Today"], out var d) ? d : null;
    public DateOnly Today => _today ?? DateOnly.FromDateTime(time.GetLocalNow().DateTime);
    public DateTime UtcNow => time.GetUtcNow().UtcDateTime;
}

/// <summary>Thrown for business-rule violations; mapped to 400/409 problem details by the API.</summary>
public class DomainException(string code, string message) : Exception(message)
{
    public string Code { get; } = code;
}

public record NewSeries(int? Number, DateOnly? CtSimulationDate, DateOnly? ContouringDate, DateOnly? StartDate, string? Note);
public record NewCourse(int? Number, int? SiteId, int? TechniqueId, int? MachineId, string? Note);

/// <summary>
/// Domain operations on series, courses and their step states. Each method writes its events via IEventLog
/// and calls SaveChangesAsync; wrap several calls in a transaction if they must commit together.
/// Lane A owns the rules; lanes B and D call this instead of touching step states directly.
/// </summary>
public interface IWorkflowService
{
    /// <summary>Creates a series with all its step states. Number null → next free number; a higher unused number is allowed.</summary>
    Task<Series> CreateSeriesAsync(int patientId, NewSeries data, CancellationToken ct = default);

    /// <summary>Adds a course (and its course-scoped step states). Number null → next free number.</summary>
    Task<Course> AddCourseAsync(int seriesId, NewCourse data, CancellationToken ct = default);

    /// <summary>
    /// Re-derives RecordAndVerifyDate, step statuses (Pending/Open/NotApplicable) and due dates. Does not save.
    /// The series must be loaded with Courses (+Technique) and Steps.
    /// </summary>
    void Recalculate(Series series);

    /// <summary>
    /// Soft delete (<c>IsDeleted = true</c>, never a physical delete). A reason is required (400 <c>Validation</c>); writes
    /// <c>SeriesDeleted</c>. Already deleted or unknown → 404. Its number stays reserved for the default numbering.
    /// </summary>
    Task DeleteSeriesAsync(int seriesId, string reason, CancellationToken ct = default);

    /// <summary>
    /// Brings a deleted series back and writes <c>SeriesRestored</c>. Not deleted → 409 <c>NotDeleted</c>; a live series
    /// of the patient meanwhile took the number → 409 <c>NumberTaken</c>. A deleted patient is restored with it (409
    /// <c>BirthNumberExists</c> when a new patient took the birth number).
    /// </summary>
    Task RestoreSeriesAsync(int seriesId, CancellationToken ct = default);

    Task<int> NextSeriesNumberAsync(int patientId, CancellationToken ct = default);
    Task<int> NextCourseNumberAsync(int seriesId, CancellationToken ct = default);
}

public sealed class WorkflowService(AppDbContext db, IEventLog events, IWorkingCalendar calendar, IAppClock clock) : IWorkflowService
{
    public async Task<int> NextSeriesNumberAsync(int patientId, CancellationToken ct = default) =>
        // Deleted series count too: their numbers are not reused by default (as in Access, where the flag kept the name).
        (await db.Series.Where(s => s.PatientId == patientId).MaxAsync(s => (int?)s.Number, ct) ?? 0) + 1;

    public async Task<int> NextCourseNumberAsync(int seriesId, CancellationToken ct = default) =>
        (await db.Courses.Where(c => c.SeriesId == seriesId).MaxAsync(c => (int?)c.Number, ct) ?? 0) + 1;

    public async Task<Series> CreateSeriesAsync(int patientId, NewSeries data, CancellationToken ct = default)
    {
        var next = await NextSeriesNumberAsync(patientId, ct);
        var number = data.Number ?? next;
        if (number < 1) throw new DomainException("InvalidNumber", "Číslo série musí být alespoň 1.");
        if (await db.Series.AnyAsync(s => s.PatientId == patientId && s.Number == number && !s.HasOpenDataIssue && !s.IsDeleted, ct))
            throw new DomainException("NumberTaken", $"Série C{number} u pacienta už existuje.");

        var series = new Series
        {
            PatientId = patientId,
            Number = number,
            CtSimulationDate = data.CtSimulationDate,
            ContouringDate = data.ContouringDate,
            StartDate = data.StartDate,
            Note = data.Note,
            CreatedAt = clock.UtcNow,
        };
        foreach (var def in WorkflowSteps.Definitions.Where(d => d.Scope == StepScope.Series))
        {
            series.Steps.Add(new WorkflowStepState { Step = def.Step, Status = StepStatus.Pending });
        }
        if (data.CtSimulationDate is not null)
        {
            var ctStep = series.Steps.First(s => s.Step == WorkflowStep.CtSimulation);
            ctStep.Status = StepStatus.Done;
            ctStep.CompletedAt = clock.UtcNow;
        }
        Recalculate(series);
        db.Series.Add(series);
        await db.SaveChangesAsync(ct);

        events.Append(EventTypes.SeriesCreated, nameof(Series), series.Id, series.Id, patientId,
            data: new { series.Number, series.CtSimulationDate, series.ContouringDate, series.StartDate });
        await db.SaveChangesAsync(ct);
        return series;
    }

    public async Task DeleteSeriesAsync(int seriesId, string reason, CancellationToken ct = default)
    {
        if (string.IsNullOrWhiteSpace(reason)) throw new DomainException("Validation", "Napište důvod smazání.");
        var series = await db.Series.FirstOrDefaultAsync(s => s.Id == seriesId && !s.IsDeleted, ct)
            ?? throw new DomainException("NotFound", "Série neexistuje.");
        series.IsDeleted = true;
        series.UpdatedAt = clock.UtcNow;
        events.Append(EventTypes.SeriesDeleted, nameof(Series), series.Id, series.Id, series.PatientId,
            changes: [new FieldChange("isDeleted", false, true)], data: new { series.Number }, reason: reason.Trim());
        await db.SaveChangesAsync(ct);
    }

    public async Task RestoreSeriesAsync(int seriesId, CancellationToken ct = default)
    {
        var series = await db.Series.Include(s => s.Patient).FirstOrDefaultAsync(s => s.Id == seriesId, ct)
            ?? throw new DomainException("NotFound", "Série neexistuje.");
        if (!series.IsDeleted) throw new DomainException("NotDeleted", "Série není smazaná.");
        if (!series.HasOpenDataIssue && await db.Series.AnyAsync(s => s.PatientId == series.PatientId && s.Number == series.Number
                                                                      && !s.IsDeleted && !s.HasOpenDataIssue, ct))
            throw new DomainException("NumberTaken", $"Číslo C{series.Number} už u pacienta používá jiná série, obnovení není možné.");

        var patient = series.Patient;
        var patientRestored = patient.IsDeleted;
        if (patientRestored)
        {
            if (await db.Patients.AnyAsync(p => p.BirthNumber == patient.BirthNumber && !p.IsDeleted, ct))
                throw new DomainException("BirthNumberExists", "Rodné číslo už má jiný pacient, obnovení není možné.");
            patient.IsDeleted = false;
            patient.UpdatedAt = clock.UtcNow;
            events.Append(EventTypes.PatientRestored, nameof(Patient), patient.Id, patientId: patient.Id,
                changes: [new FieldChange("isDeleted", true, false)]);
        }
        series.IsDeleted = false;
        series.UpdatedAt = clock.UtcNow;
        events.Append(EventTypes.SeriesRestored, nameof(Series), series.Id, series.Id, series.PatientId,
            changes: [new FieldChange("isDeleted", true, false)], data: new { series.Number, patientRestored });
        await db.SaveChangesAsync(ct);
    }

    public async Task<Course> AddCourseAsync(int seriesId, NewCourse data, CancellationToken ct = default)
    {
        var series = await db.Series
            .Include(s => s.Courses).ThenInclude(c => c.Technique)
            .Include(s => s.Steps)
            .FirstOrDefaultAsync(s => s.Id == seriesId, ct)
            ?? throw new DomainException("NotFound", "Série neexistuje.");

        var number = data.Number ?? (series.Courses.Select(c => (int?)c.Number).Max() ?? 0) + 1;
        if (number < 1) throw new DomainException("InvalidNumber", "Číslo kurzu musí být alespoň 1.");
        if (series.Courses.Any(c => c.Number == number && !c.HasOpenDataIssue))
            throw new DomainException("NumberTaken", $"Kurz C{series.Number}.{number} už existuje.");

        var course = new Course
        {
            Number = number,
            SiteId = data.SiteId,
            TechniqueId = data.TechniqueId,
            MachineId = data.MachineId,
            Note = data.Note,
            CreatedAt = clock.UtcNow,
        };
        if (data.TechniqueId is not null)
            course.Technique = await db.Techniques.FindAsync([data.TechniqueId.Value], ct);
        series.Courses.Add(course);
        foreach (var def in WorkflowSteps.Definitions.Where(d => d.Scope == StepScope.Course))
        {
            series.Steps.Add(new WorkflowStepState { Step = def.Step, Course = course, Status = StepStatus.Pending });
        }
        Recalculate(series);
        await db.SaveChangesAsync(ct);

        events.Append(EventTypes.CourseAdded, nameof(Course), course.Id, series.Id, series.PatientId,
            data: new { course.Number, course.SiteId, course.TechniqueId, course.MachineId });
        await db.SaveChangesAsync(ct);
        return course;
    }

    public void Recalculate(Series series)
    {
        series.RecordAndVerifyDate = series.StartDate is { } start ? calendar.PreviousWorkingDay(start) : null;

        // Statuses: walk steps in order; the first unfinished order level is Open, later ones Pending.
        var openFound = false;
        foreach (var def in WorkflowSteps.Definitions.OrderBy(d => d.Order))
        {
            var states = series.Steps.Where(s => s.Step == def.Step).ToList();
            foreach (var state in states)
            {
                if (def.Step == WorkflowStep.Verification && state.Course?.Technique is { RequiresVerification: false })
                {
                    if (state.Status != StepStatus.Done) state.Status = StepStatus.NotApplicable;
                }
                else if (state.Status == StepStatus.NotApplicable)
                {
                    state.Status = StepStatus.Pending;
                }
            }

            var unfinished = states.Where(s => s.Status is StepStatus.Pending or StepStatus.Open).ToList();
            foreach (var state in unfinished) state.Status = openFound ? StepStatus.Pending : StepStatus.Open;
            if (unfinished.Count > 0) openFound = true;

            foreach (var state in states) state.DueDate = DueDate(def, series, state);
        }
    }

    private DateOnly? DueDate(WorkflowStepDefinition def, Series series, WorkflowStepState state) => def.DeadlineRule switch
    {
        DeadlineRule.CtSimulationPlusOneWorkingDay => series.CtSimulationDate is { } ct ? calendar.AddWorkingDays(ct, 1) : null,
        DeadlineRule.ContouringDate => series.ContouringDate,
        DeadlineRule.ContouringPlusPlanningDays => PlanningDue(series),
        DeadlineRule.RecordAndVerifyDate => series.RecordAndVerifyDate,
        DeadlineRule.StartDate => series.StartDate,
        _ => null,
    };

    private DateOnly? PlanningDue(Series series)
    {
        if (series.ContouringDate is not { } contouring) return series.RecordAndVerifyDate;
        var days = series.Courses.Where(c => c.IsActive).Select(c => c.Technique?.PlanningDays ?? 0).DefaultIfEmpty(0).Max();
        var due = calendar.AddWorkingDays(contouring, days);
        return series.RecordAndVerifyDate is { } rv && rv < due ? rv : due;
    }
}
