using System.Data;
using System.Security.Cryptography;
using System.Text.Json;
using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using RtCareFlow.App.Data;
using RtCareFlow.App.Domain;
using RtCareFlow.App.Features.SeriesFeature;

namespace RtCareFlow.App.Dashboard;

/// <summary>Joins the activity export (via <see cref="MachineDashboardService"/>) with the courses in our workflow.</summary>
public sealed class MachineForecastService(
    MachineDashboardService activities, AppDbContext db, IWorkingCalendar calendar, IAppClock clock, IOptions<DashboardOptions> options)
{
    private static readonly Lock CacheLock = new();
    private static (object Rows, object Options, string Machines, Fitted Value)? _cache;

    /// <summary>The model plus, per our machine name, which export machine ids feed it and how they were matched.</summary>
    private sealed record Fitted(ForecastModel Model, IReadOnlyDictionary<string, (string ExportId, string MatchedBy)> Sources);

    private ForecastOptions Options => options.Value.Forecast;

    /// <summary>
    /// The fitted model on the export with its machines renamed to ours (see <see cref="MachineMatcher"/>). Refitted only
    /// when the export, the options or our machines (name, ExternalId, active) change.
    /// </summary>
    private async Task<Fitted> ModelAsync(CancellationToken ct)
    {
        var (rows, known) = activities.Activities();
        var machines = await db.Machines.AsNoTracking().OrderBy(m => m.Id)
            .Select(m => new { m.Name, m.ExternalId, m.IsActive }).ToListAsync(ct);
        var key = string.Join("|", machines.Select(m => $"{m.Name}:{m.ExternalId}:{m.IsActive}"));
        lock (CacheLock)
        {
            if (_cache is { } c && ReferenceEquals(c.Rows, rows) && ReferenceEquals(c.Options, Options) && c.Machines == key) return c.Value;
            var match = MachineMatcher.Build(machines.Select(m => (m.Name, m.ExternalId, m.IsActive)));
            var sources = new Dictionary<string, (string, string)>();
            var mapped = rows.Select(r =>
            {
                var m = match(r);
                sources.TryAdd(m.Name, (string.IsNullOrEmpty(r.MachineExternalId) ? r.Machine : r.MachineExternalId, m.MatchedBy));
                return r with { Machine = m.Name };
            }).ToList();
            var fitted = new Fitted(MachineForecastCalculator.Fit(mapped, known, Options), sources);
            _cache = (rows, Options, key, fitted);
            return fitted;
        }
    }

    public async Task<MachineForecastDto> GetForecastAsync(DateOnly? from, int? days, CancellationToken ct)
    {
        var (model, sources) = await ModelAsync(ct);
        var asOf = model.AsOf(clock.Today);
        var pipeline = await PipelineAsync(asOf, ct);
        var dto = MachineForecastCalculator.Forecast(model, pipeline, calendar, asOf, from ?? asOf, Math.Clamp(days ?? 15, 1, 40), Options);
        return dto with
        {
            Machines = dto.Machines
                .Select(m => sources.TryGetValue(m.Machine, out var s) ? m with { ExportMachineId = s.ExportId, MatchedBy = s.MatchedBy } : m)
                .ToList(),
        };
    }

    public async Task<MachineRebalanceDto?> PreviewRebalanceAsync(string group, DateOnly? from, int? days, CancellationToken ct)
    {
        var (model, _) = await ModelAsync(ct);
        if (!model.Machines.Any(m => m.Group == group)) return null;
        var asOf = model.AsOf(clock.Today);
        var window = MachineForecastCalculator.WorkingDays(calendar, from is { } date && date > asOf ? date : asOf,
            Math.Clamp(days ?? 15, 1, 40));
        var courses = await PipelineCoursesAsync(asOf, ct);
        var singleCoursePatients = courses.GroupBy(c => c.PatientId).Where(g => g.Count() == 1).Select(g => g.Key).ToHashSet();
        var pipeline = GroupPipeline(courses);
        var candidates = pipeline.Select((c, index) => (Course: c, Index: index))
            .Where(x => x.Course.CanMove && x.Course.Load.Start > asOf && singleCoursePatients.Contains(x.Course.PatientId))
            .OrderBy(x => x.Course.CourseId)
            .Select(x => new RebalanceCandidate(x.Index, x.Course.CourseId, x.Course.SeriesId, x.Course.Code)).ToList();
        var activeMachines = await db.Machines.AsNoTracking().Where(m => m.IsActive).ToListAsync(ct);
        var machineIds = activeMachines.GroupBy(m => m.Name, StringComparer.OrdinalIgnoreCase)
            .Where(g => g.Count() == 1).ToDictionary(g => g.Key, g => g.Single().Id, StringComparer.OrdinalIgnoreCase);
        var preview = MachineRebalance.Preview(model, calendar, group, window, pipeline.Select(c => c.Load).ToList(), candidates, machineIds, ct);
        return preview with { Revision = Convert.ToHexString(SHA256.HashData(JsonSerializer.SerializeToUtf8Bytes(preview))) };
    }

    public async Task<ApplyMachineRebalanceDto> ApplyRebalanceAsync(ApplyMachineRebalanceRequest req, SeriesService series, CancellationToken ct)
    {
        try
        {
            await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.Serializable, ct);
            var preview = await PreviewRebalanceAsync(req.Group, req.From, req.Days, ct);
            if (preview is null || preview.Moves.Count == 0 || preview.Revision != req.Revision) throw StalePreview();

            foreach (var move in preview.Moves)
                await series.ApplyMachineMoveAsync(move.SeriesId, move.CourseId, move.FromMachineId, move.ToMachineId,
                    "Vyrovnání vytížení přístrojů", ct);

            await tx.CommitAsync(ct);
            return new ApplyMachineRebalanceDto(preview.Moves.Count);
        }
        catch (Exception error) when (error.GetBaseException() is SqlException { Number: 1205 } || error is Microsoft.EntityFrameworkCore.DbUpdateConcurrencyException)
        {
            throw StalePreview();
        }
    }

    private static DomainException StalePreview() => new("StaleRebalancePreview", "Návrh se změnil. Zkontrolujte nový návrh a potvrďte ho znovu.");

    public async Task<MachineSuggestionDto> SuggestAsync(DateOnly? startDate, DateOnly? ctSimulationDate, int? techniqueId, CancellationToken ct)
    {
        var (model, _) = await ModelAsync(ct);
        var today = model.AsOf(clock.Today);
        var pipeline = await PipelineAsync(today, ct);

        DateOnly start;
        string source;
        if (startDate is { } s) (start, source) = (s, "Given");
        else if (ctSimulationDate is { } c) (start, source) = (calendar.AddWorkingDays(c, await LeadDaysAsync(ct)), "FromCtSimulation");
        else (start, source) = (calendar.AddWorkingDays(today, Options.DefaultLeadDays), "Default");
        if (start < today) (start, source) = (today, "AsOf");
        start = MachineForecastCalculator.WorkingDays(calendar, start, 1)[0];

        var technique = techniqueId is { } t ? await db.Techniques.AsNoTracking().Where(x => x.Id == t).Select(x => x.Name).FirstOrDefaultAsync(ct) : null;
        var category = Options.CategoryOfTechnique(technique);
        var courseDays = model.CourseDays(category);

        var machines = await db.Machines.AsNoTracking().Where(m => m.IsActive).OrderBy(m => m.Name)
            .Select(m => new { m.Id, m.Name }).ToListAsync(ct);
        var items = MachineForecastCalculator.Suggest(model, pipeline, calendar, machines.Select(m => (m.Id, m.Name)).ToList(), start, courseDays, category);
        var window = MachineForecastCalculator.WorkingDays(calendar, start, courseDays);
        return new MachineSuggestionDto(today, start, source, category, courseDays, window[0], window[^1], items);
    }

    /// <summary>
    /// Active courses with a machine whose series hasn't started yet; one per patient and machine (a patient is treated
    /// once a day). Start = StartDate, else the working day after the R&amp;V date, else CT simulation + typical lead.
    /// Category from the course's technique (SBRT → stereotactic…).
    /// </summary>
    private async Task<List<PipelineStart>> PipelineAsync(DateOnly today, CancellationToken ct) =>
        GroupPipeline(await PipelineCoursesAsync(today, ct)).Select(r => r.Load).ToList();

    private static List<PipelineCourse> GroupPipeline(List<PipelineCourse> courses) => courses
        .GroupBy(r => (r.PatientId, r.Load.Machine)).Select(g => g.MinBy(r => r.Load.Start)!).ToList();

    private sealed record PipelineCourse(int CourseId, int SeriesId, int PatientId, string Code, PipelineStart Load, bool CanMove);

    private async Task<List<PipelineCourse>> PipelineCoursesAsync(DateOnly today, CancellationToken ct)
    {
        var rows = await db.Courses.AsNoTracking()
            .Where(c => c.IsActive && c.MachineId != null && !c.Series.IsDeleted && !c.Series.IsArchived)
            .Where(c => !c.Series.Steps.Any(s => s.Step == WorkflowStep.Start && s.Status == StepStatus.Done))
            .Select(c => new
            {
                c.Series.PatientId, Machine = c.Machine!.Name, Technique = c.Technique != null ? c.Technique.Name : null,
                c.Series.StartDate, c.Series.RecordAndVerifyDate, c.Series.CtSimulationDate,
                CourseId = c.Id, c.SeriesId, SeriesNumber = c.Series.Number, CourseNumber = c.Number,
                CanMove = c.Machine.IsActive && !c.IsPlanned && !c.IsVerified && !c.HasOpenDataIssue
                    && !c.Series.HasOpenDataIssue && !c.Series.Steps.Any(s => s.Status == StepStatus.Done
                        && (s.Step == WorkflowStep.Planning || s.Step == WorkflowStep.Verification || s.Step == WorkflowStep.RecordAndVerify)),
            })
            .ToListAsync(ct);
        if (rows.Count == 0) return [];
        var lead = rows.Any(r => r.StartDate is null && r.RecordAndVerifyDate is null) ? await LeadDaysAsync(ct) : Options.DefaultLeadDays;
        return rows
            .Select(r => (Course: r, Start: r.StartDate
                ?? (r.RecordAndVerifyDate is { } rv ? calendar.AddWorkingDays(rv, 1) : (DateOnly?)null)
                ?? (r.CtSimulationDate is { } ctd ? calendar.AddWorkingDays(ctd, lead) : (DateOnly?)null)))
            .Where(r => r.Start is { } s && s >= today)
            .Select(r => new PipelineCourse(r.Course.CourseId, r.Course.SeriesId, r.Course.PatientId,
                $"C{r.Course.SeriesNumber}.{r.Course.CourseNumber}",
                new PipelineStart(r.Course.Machine, r.Start!.Value, Options.CategoryOfTechnique(r.Course.Technique)),
                r.Course.CanMove && r.Course.StartDate is not null))
            .ToList();
    }

    /// <summary>Median working days from CT simulation to start over our series that have both dates.</summary>
    private async Task<int> LeadDaysAsync(CancellationToken ct)
    {
        var pairs = await db.Series.AsNoTracking()
            .Where(s => !s.IsDeleted && s.CtSimulationDate != null && s.StartDate != null && s.StartDate >= s.CtSimulationDate)
            .Select(s => new { Ct = s.CtSimulationDate!.Value, Start = s.StartDate!.Value })
            .ToListAsync(ct);
        if (pairs.Count == 0) return Options.DefaultLeadDays;
        var leads = pairs.Select(p => MachineForecastCalculator.WorkingDaysBetween(calendar, p.Ct, p.Start)).Order().ToList();
        return Math.Max(1, leads[leads.Count / 2]);
    }
}

/// <summary>Expected machine load per machine and working day.</summary>
/// <param name="AsOf">The forecast's "today": the app's today, never before the export was taken.</param>
/// <param name="BookedUntil">The earliest machine horizon in the export; days after a machine's horizon are estimates.</param>
public record MachineForecastDto(
    DateOnly AsOf,
    DateOnly From,
    DateOnly To,
    IReadOnlyList<DateOnly> Days,
    IReadOnlyList<MachineSetupDto> Machines,
    IReadOnlyList<MachineGroupDto> Groups,
    DateOnly? BookedUntil,
    IReadOnlyList<MachineForecastCellDto> Cells,
    ForecastAssumptionsDto Assumptions);

/// <param name="Group">Equivalent machines share a group; balance and recommendations stay inside it.</param>
/// <param name="ShiftSource">Config (fixed shift) | History (median working window in the export) | None.</param>
/// <param name="HasData">The export has activities for the machine.</param>
/// <param name="ChangeoverMinutes">Measured gap between two patients on this machine (how tightly it is scheduled).</param>
/// <param name="GroupIndex">The group's position (groups with data first): the page's group colour.</param>
/// <param name="ExportMachineId">The export's machine id feeding this machine ("TrueBeam_LU3"); null without data.</param>
/// <param name="MatchedBy">ExternalId (Machines.ExternalId = the export id) | Name (no ExternalId set; Name = the id without its prefix) | None.</param>
public record MachineSetupDto(string Machine, string Group, TimeOnly? ShiftStart, TimeOnly? ShiftEnd, string ShiftSource, double ShiftMinutes,
    int NewPatientLimit, bool HasData, double ChangeoverMinutes, int GroupIndex, string? ExportMachineId = null, string MatchedBy = "None");

/// <param name="Booked">Patients booked in the export that day (only when IsEstimate = false).</param>
/// <param name="Continuing">Expected export patients still on treatment after the machine's horizon.</param>
/// <param name="Pipeline">Expected patients from our courses that start after the horizon.</param>
/// <param name="Patients">All expected patients.</param>
/// <param name="Minutes">Expected machine minutes: sessions by activity type + changeover.</param>
/// <param name="Utilisation">Minutes ÷ ShiftMinutes (1 = the shift is full).</param>
/// <param name="NewPatients">New patients (activities flagged as new patient) that day.</param>
/// <param name="IsChallenging">NewPatients above the soft limit: possible, but a hard day.</param>
/// <param name="HasData">False for a machine without export data or shift: show "no data", not 0 %.</param>
public record MachineForecastCellDto(
    string Machine,
    DateOnly Day,
    int Booked,
    double Continuing,
    double Pipeline,
    double Patients,
    double Minutes,
    double ShiftMinutes,
    double Utilisation,
    double NewPatients,
    int NewPatientLimit,
    bool IsChallenging,
    bool IsEstimate,
    bool HasData);

/// <param name="Spread">Most-loaded minus least-loaded average utilisation inside the group (0 with fewer than two machines with data).</param>
/// <param name="IsBalanced">Spread ≤ Threshold.</param>
/// <param name="Index">The group's position (groups with data first): the page's group colour, the same in the suggestion.</param>
public record MachineGroupDto(
    string Name,
    int Index,
    IReadOnlyList<string> Machines,
    IReadOnlyList<MachineLoadDto> Loads,
    double Spread,
    string? MostLoaded,
    string? LeastLoaded,
    bool IsBalanced,
    double Threshold);

/// <param name="ChallengingDays">Days in the period above the new-patient limit.</param>
public record MachineLoadDto(string Machine, double AverageUtilisation, double AveragePatients, int ChallengingDays);

/// <param name="Method">Segmented (exit rate per patient category) or Pooled (one rate): the one with the smaller backtest error.</param>
/// <param name="PooledExitRate">Share of all patients finishing their course on a working day.</param>
/// <param name="ChangeoverSource">History (measured gap between patients) | Config | Fallback.</param>
/// <param name="NewPatientActivities">Activities counted as a new patient.</param>
/// <param name="PipelineCourses">Courses from our workflow counted as upcoming starts.</param>
public record ForecastAssumptionsDto(
    string Method,
    double PooledExitRate,
    IReadOnlyList<PatientSegmentDto> Segments,
    BacktestDto Backtest,
    IReadOnlyList<ActivityMinutesDto> ActivityMinutes,
    double ChangeoverMinutes,
    string ChangeoverSource,
    IReadOnlyList<string> NewPatientActivities,
    int PipelineCourses);

/// <param name="Category">Standard | Stereotactic | Paediatric | NonStandard | Tbi (from the patient's activities).</param>
/// <param name="CourseDays">1 ÷ ExitRate: expected working days on the machine.</param>
public record PatientSegmentDto(string Category, double ExitRate, int CourseDays, int Patients, int Exits);

/// <summary>The estimate tested on the export's last days (held out): mean absolute error in patients per machine and day.</summary>
public record BacktestDto(DateOnly? Cutoff, int Days, double? PooledError, double? SegmentedError, double MeanActual);

/// <param name="Source">History (median of completed sessions) | Config.</param>
public record ActivityMinutesDto(string Activity, double Minutes, int Samples, string Source);

/// <param name="AsOf">The forecast's "today".</param>
/// <param name="StartDateSource">Given | FromCtSimulation (CT date + median lead) | Default (AsOf + lead) | AsOf (a past date moved to AsOf).</param>
/// <param name="Category">Patient category from the technique (SBRT → Stereotactic…), which sets the course length and minutes.</param>
/// <param name="CourseDays">Working days the course is assumed to take.</param>
/// <param name="Items">Active machines by group, least loaded first.</param>
public record MachineSuggestionDto(
    DateOnly AsOf,
    DateOnly StartDate,
    string StartDateSource,
    string Category,
    int CourseDays,
    DateOnly From,
    DateOnly To,
    IReadOnlyList<MachineSuggestionItemDto> Items);

/// <param name="MachineId">Machines.Id, the value of Course.MachineId.</param>
/// <param name="AverageUtilisation">Average expected utilisation (minutes ÷ shift) over the course's days, the new patient included; null without data.</param>
/// <param name="NewPatientsOnStart">New patients on the start day, this one included.</param>
/// <param name="IsChallengingStart">NewPatientsOnStart above the soft limit.</param>
/// <param name="EarliestCalmStart">First working day from the start where one more new patient stays within the limit.</param>
/// <param name="IsRecommended">The least loaded machine of its group (groups with at least two machines with data).</param>
/// <param name="GroupIndex">Same number as MachineGroupDto.Index (the group colour); null for a machine the forecast doesn't know.</param>
public record MachineSuggestionItemDto(
    int MachineId,
    string Name,
    string Group,
    int? GroupIndex,
    double? AverageUtilisation,
    double? PeakUtilisation,
    double? AveragePatients,
    double? NewPatientsOnStart,
    int NewPatientLimit,
    bool IsChallengingStart,
    DateOnly? EarliestCalmStart,
    bool IsRecommended);
