using RtCareFlow.App.Domain;

namespace RtCareFlow.App.Dashboard;

/// <summary>Config <c>Dashboard:Forecast</c>. Everything is optional; defaults are learned from the activity export.</summary>
public sealed class ForecastOptions
{
    /// <summary>Equivalent machines: group name → machine names. Balance and recommendations stay inside a group.</summary>
    public Dictionary<string, string[]> Groups { get; set; } = [];
    /// <summary>Fixed shift per machine, "07:00-19:00". Default: the median first start / last end in the export (15 min).</summary>
    public Dictionary<string, string> Shifts { get; set; } = [];
    /// <summary>Activity names that mark a new patient (the soft daily limit). Default: only "1_New Start".</summary>
    public string[]? NewPatientActivities { get; set; }
    /// <summary>Soft limit of new patients per machine and day; more is possible but makes the day hard.</summary>
    public int NewPatientLimit { get; set; } = 5;
    public Dictionary<string, int> MachineNewPatientLimit { get; set; } = [];
    /// <summary>Minutes per session by activity name; overrides the median measured in the export.</summary>
    public Dictionary<string, double> ActivityMinutes { get; set; } = [];
    /// <summary>Minutes between two patients; default measured: (working window − session minutes) ÷ patients.</summary>
    public double? ChangeoverMinutes { get; set; }
    /// <summary>Technique name → patient category for courses from our workflow (e.g. SBRT → Stereotactic).</summary>
    public Dictionary<string, string> TechniqueCategories { get; set; } = [];
    /// <summary>Working days from CT simulation to start when our history has no pairs to learn from.</summary>
    public int DefaultLeadDays { get; set; } = 10;
    /// <summary>Spread (max − min average utilisation within a group) above which the group counts as unevenly used.</summary>
    public double BalancedSpread { get; set; } = 0.15;
    /// <summary>Export days held out to test the estimate.</summary>
    public int BacktestDays { get; set; } = 5;
    /// <summary>Patient-days of the overall rate mixed into each category's rate, so small categories stay sane.</summary>
    public double ShrinkagePatientDays { get; set; } = 30;

    public static readonly string[] DefaultNewPatientActivities = ["1_New Start"];
    public IReadOnlyList<string> NewPatientActivityNames => NewPatientActivities is { Length: > 0 } a ? a : DefaultNewPatientActivities;

    public static readonly Dictionary<string, string> DefaultTechniqueCategories = new(StringComparer.OrdinalIgnoreCase)
    {
        ["SBRT"] = PatientCategory.Stereotactic, ["SRT"] = PatientCategory.Stereotactic, ["SRS"] = PatientCategory.Stereotactic,
        ["TBI"] = PatientCategory.Tbi,
    };

    public string CategoryOfTechnique(string? technique)
    {
        if (technique is null) return PatientCategory.Standard;
        foreach (var (k, v) in TechniqueCategories)
            if (string.Equals(k, technique, StringComparison.OrdinalIgnoreCase)) return v;
        return DefaultTechniqueCategories.TryGetValue(technique, out var c) ? c : PatientCategory.Standard;
    }
}

/// <summary>
/// Ties the export's machines to ours: by <c>Machines.ExternalId</c> = the export's machine id ("TrueBeam_LU3"), else
/// — for a machine without an ExternalId — by <c>Machines.Name</c> = the id without its prefix ("LU3"). Active machines win
/// over inactive ones with the same id or name. An export machine that matches nothing keeps its full id, so its data
/// never lands on one of our machines by accident (it shows up as its own machine, without a group).
/// </summary>
public static class MachineMatcher
{
    public const string ByExternalId = "ExternalId", ByName = "Name", None = "None";

    public sealed record Match(string Name, string MatchedBy);

    public static Func<PatientActivity, Match> Build(IEnumerable<(string Name, string? ExternalId, bool IsActive)> machines)
    {
        var list = machines.OrderByDescending(m => m.IsActive).ToList();
        var byExternal = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        var byName = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        foreach (var m in list)
        {
            if (!string.IsNullOrWhiteSpace(m.ExternalId)) byExternal.TryAdd(m.ExternalId.Trim(), m.Name);
            else byName.TryAdd(m.Name, m.Name);   // a machine with an ExternalId is matched only by it
        }
        return r =>
        {
            var id = string.IsNullOrEmpty(r.MachineExternalId) ? r.Machine : r.MachineExternalId;
            if (byExternal.TryGetValue(id, out var n)) return new Match(n, ByExternalId);
            if (byName.TryGetValue(r.Machine, out n)) return new Match(n, ByName);
            return new Match(id, None);
        };
    }
}

/// <summary>Patient groups that differ in course length and session minutes, read from a patient's activities.</summary>
public static class PatientCategory
{
    public const string Standard = "Standard", Stereotactic = "Stereotactic", Paediatric = "Paediatric", NonStandard = "NonStandard", Tbi = "Tbi";
    public static readonly string[] All = [Standard, Stereotactic, Paediatric, NonStandard, Tbi];

    /// <summary>The activity a patient of the category has on an ordinary treatment day.</summary>
    public static string DailyActivity(string category) => category switch
    {
        Stereotactic => "10_SBRT",
        Paediatric => "8_ RT DETI",
        NonStandard => "5_NESTANDARDNI FRAKCIONACE",
        Tbi => "90_TBI",
        _ => "2_Daily Treatment",
    };

    public static string Of(IEnumerable<string> activities)
    {
        var set = activities as ISet<string> ?? activities.ToHashSet();
        if (set.Overlaps(MachineDashboardCalculator.Stereotactic)) return Stereotactic;
        if (set.Contains("90_TBI")) return Tbi;
        if (set.Overlaps(MachineDashboardCalculator.Paediatric)) return Paediatric;
        if (set.Contains("5_NESTANDARDNI FRAKCIONACE")) return NonStandard;
        return Standard;
    }
}

/// <summary>A course from our workflow that the export has no bookings for yet: one patient expected to start on a machine.</summary>
public sealed record PipelineStart(string Machine, DateOnly Start, string Category = PatientCategory.Standard);

/// <summary>One machine's setup: its group, fixed shift and new-patient limit.</summary>
/// <param name="GroupIndex">The group's position (groups with data first, in config order): the page picks the group's colour by it.</param>
public sealed record MachineSetup(string Machine, string Group, TimeOnly? ShiftStart, TimeOnly? ShiftEnd, string ShiftSource, int NewPatientLimit, bool HasData,
    int GroupIndex = 0)
{
    public double ShiftMinutes => ShiftStart is { } s && ShiftEnd is { } e && e > s ? (e - s).TotalMinutes : 0;
}

/// <summary>A booked day on a machine, from the export.</summary>
public sealed record DayLoad(int Patients, double Minutes, int NewPatients);

/// <summary>A patient on the machine on its last booked day: they continue after it and finish at their category's rate.</summary>
public sealed record OnHorizon(string Category);

public sealed record SegmentRate(string Category, double ExitRate, int Patients, int Exits, int PatientDays);

/// <summary>The estimate tested on the export's last days: mean absolute error, patients per machine and day.</summary>
public sealed record Backtest(DateOnly? Cutoff, int Days, double? PooledError, double? SegmentedError, double MeanActual);

/// <summary>Everything the forecast learned from the export.</summary>
public sealed class ForecastModel
{
    public required IReadOnlyDictionary<(string Machine, DateOnly Day), DayLoad> Booked { get; init; }
    /// <summary>Per machine: the last day with a booked treatment (the export's horizon).</summary>
    public required IReadOnlyDictionary<string, DateOnly> BookedUntil { get; init; }
    public required IReadOnlyDictionary<string, List<OnHorizon>> OnHorizon { get; init; }
    public required double PooledRate { get; init; }
    public required IReadOnlyDictionary<string, SegmentRate> Segments { get; init; }
    /// <summary>"Segmented" (a rate per patient category) or "Pooled" (one rate), whichever had the smaller backtest error.</summary>
    public required string Method { get; init; }
    public required Backtest Backtest { get; init; }
    public required IReadOnlyDictionary<string, (double Minutes, int Samples, string Source)> ActivityMinutes { get; init; }
    /// <summary>Minutes between two patients over all machines (the fallback for a machine without finished days).</summary>
    public required double ChangeoverMinutes { get; init; }
    public required string ChangeoverSource { get; init; }
    /// <summary>Per machine: how tightly it is scheduled (measured gap between patients).</summary>
    public required IReadOnlyDictionary<string, double> MachineChangeover { get; init; }
    public required IReadOnlyList<string> NewPatientActivities { get; init; }
    public required IReadOnlyList<MachineSetup> Machines { get; init; }
    /// <summary>The day after the last completed treatment: when the export was taken.</summary>
    public DateOnly? ExportDate { get; init; }

    public MachineSetup? Machine(string name) => Machines.FirstOrDefault(m => m.Machine == name);

    public double Rate(string category) =>
        Method == "Segmented" && Segments.TryGetValue(category, out var s) ? s.ExitRate : PooledRate;

    public int CourseDays(string category) => Math.Clamp((int)Math.Round(1 / Rate(category)), 1, 40);

    public double MinutesOf(string activity) =>
        ActivityMinutes.TryGetValue(activity, out var m) ? m.Minutes
        : ActivityMinutes.TryGetValue("2_Daily Treatment", out var d) ? d.Minutes : MachineForecastCalculator.FallbackMinutes;

    public double Changeover(string machine) => MachineChangeover.TryGetValue(machine, out var c) ? c : ChangeoverMinutes;

    /// <summary>Minutes a patient of the category takes on an ordinary day on the machine, changeover included.</summary>
    public double DailyMinutes(string category, string machine) => MinutesOf(PatientCategory.DailyActivity(category)) + Changeover(machine);

    /// <summary>Minutes of a new patient's first session on the machine, changeover included.</summary>
    public double NewPatientMinutes(string machine) => MinutesOf(NewPatientActivities[0]) + Changeover(machine);

    /// <summary>The forecast's "today": the app's today, but never before the export was taken.</summary>
    public DateOnly AsOf(DateOnly today) => ExportDate is { } e && e > today ? e : today;
}

/// <summary>
/// Expected machine minutes per machine and working day. Up to a machine's last booked day the export is the truth
/// (each booked session × its activity's minutes). After it: the patients on the machine that day finish at their
/// category's daily rate, and our courses that start later join (first day a new patient's session, then daily ones).
/// Utilisation = minutes ÷ the machine's shift. The export's patients carry no birth number, so the two sources are
/// never matched; the horizon cut-off keeps them from double counting.
/// </summary>
public static class MachineForecastCalculator
{
    public const double FallbackRate = 0.05;
    public const double FallbackMinutes = 12;
    public const double FallbackChangeover = 3;

    private sealed record Row(string Machine, DateOnly Day, string PatientId, string Activity, PatientActivity Source);

    public static ForecastModel Fit(IReadOnlyList<PatientActivity> activities, ISet<string>? known, ForecastOptions options)
    {
        var rows = activities
            .Where(r => r.Status != "Cancelled" && MachineDashboardCalculator.Treatment.Contains(r.Activity)
                        && (known is null || known.Contains(r.Activity)))
            .Select(r => new Row(r.Machine, DateOnly.FromDateTime(r.Appointment), r.PatientId, r.Activity, r))
            .ToList();
        var newActs = options.NewPatientActivityNames.ToList();
        var newSet = newActs.ToHashSet();

        var minutes = ActivityMinutes(rows, options);
        double Min(string a) => minutes.TryGetValue(a, out var m) ? m.Minutes
            : minutes.TryGetValue("2_Daily Treatment", out var d) ? d.Minutes : FallbackMinutes;
        var (changeover, changeoverSource) = Changeover(rows, Min, options);
        var perMachine = options.ChangeoverMinutes is not null
            ? new Dictionary<string, double>()
            : rows.GroupBy(r => r.Machine).Select(g => (g.Key, Gap: Changeover(g.ToList(), Min, options)))
                .Where(x => x.Gap.Item2 == "History").ToDictionary(x => x.Key, x => x.Gap.Item1);
        double Gap(string m) => perMachine.TryGetValue(m, out var g) ? g : changeover;

        var booked = rows.GroupBy(r => (r.Machine, r.Day)).ToDictionary(g => g.Key, g =>
        {
            var patients = g.Select(r => r.PatientId).Distinct().Count();
            var sessions = g.DistinctBy(r => (r.PatientId, r.Activity)).Sum(r => Min(r.Activity));
            var fresh = g.Where(r => newSet.Contains(r.Activity)).Select(r => r.PatientId).Distinct().Count();
            return new DayLoad(patients, sessions + patients * Gap(g.Key.Machine), fresh);
        });
        var bookedUntil = rows.GroupBy(r => r.Machine).ToDictionary(g => g.Key, g => g.Max(r => r.Day));

        var end = rows.Count > 0 ? rows.Max(r => r.Day) : default;
        var (pooled, segments) = Rates(rows, end, options.ShrinkagePatientDays);
        var backtest = RunBacktest(rows, options);
        var method = backtest is { PooledError: { } p, SegmentedError: { } s } && p < s ? "Pooled" : "Segmented";

        var categoryOf = rows.GroupBy(r => r.PatientId).ToDictionary(g => g.Key, g => PatientCategory.Of(g.Select(r => r.Activity).ToHashSet()));
        var onHorizon = bookedUntil.ToDictionary(kv => kv.Key, kv => rows
            .Where(r => r.Machine == kv.Key && r.Day == kv.Value).Select(r => r.PatientId).Distinct()
            .Select(p => new OnHorizon(categoryOf[p])).ToList());

        var done = activities.Where(r => MachineDashboardCalculator.Done.Contains(r.Status)).Select(r => DateOnly.FromDateTime(r.Appointment)).ToList();
        return new ForecastModel
        {
            Booked = booked,
            BookedUntil = bookedUntil,
            OnHorizon = onHorizon,
            PooledRate = pooled,
            Segments = segments,
            Method = method,
            Backtest = backtest,
            ActivityMinutes = minutes,
            ChangeoverMinutes = changeover,
            ChangeoverSource = changeoverSource,
            MachineChangeover = perMachine,
            NewPatientActivities = newActs,
            Machines = Machines(rows, options),
            ExportDate = done.Count > 0 ? done.Max().AddDays(1) : null,
        };
    }

    /// <summary>Median session minutes per activity from completed rows with plausible actual times; config wins.</summary>
    private static Dictionary<string, (double Minutes, int Samples, string Source)> ActivityMinutes(List<Row> rows, ForecastOptions options)
    {
        var result = rows
            .Where(r => MachineDashboardCalculator.Done.Contains(r.Source.Status))
            .Select(r => (r.Activity, Minutes: Duration(r.Source)))
            .Where(x => x.Minutes is not null)
            .GroupBy(x => x.Activity)
            .ToDictionary(g => g.Key, g => (Math.Round(Median(g.Select(x => x.Minutes!.Value)), 1), g.Count(), "History"));
        foreach (var (activity, m) in options.ActivityMinutes)
            if (m > 0) result[activity] = (m, result.TryGetValue(activity, out var h) ? h.Item2 : 0, "Config");
        return result;
    }

    /// <summary>Actual session minutes when start and end are on the appointment's day and the session is under 2 h.</summary>
    private static double? Duration(PatientActivity r) =>
        r.Start is { } s && r.End is { } e && s.Date == r.Appointment.Date && e > s && (e - s).TotalMinutes <= 120 ? (e - s).TotalMinutes : null;

    /// <summary>
    /// Past machine days that are at least 80 % finished (all their rows). Past days in the export keep a few
    /// appointments "Open" that were never closed, so "every row done" would leave almost nothing; the open ones still
    /// took their slot (the working window uses their appointment time).
    /// </summary>
    private static IEnumerable<IGrouping<(string Machine, DateOnly Day), Row>> FinishedDays(IEnumerable<Row> rows) =>
        rows.GroupBy(r => (r.Machine, r.Day))
            .Where(g => g.Count(r => MachineDashboardCalculator.Done.Contains(r.Source.Status)) >= 0.8 * g.Count());

    /// <summary>
    /// Minutes between two patients: the median gap between one session's end and the next one's start on the same
    /// machine and day (0–15 min; longer pauses are idle time, not changeover). In the export sessions run back to
    /// back, so a session's recorded minutes already hold the patient change.
    /// </summary>
    private static (double, string) Changeover(List<Row> rows, Func<string, double> min, ForecastOptions options)
    {
        if (options.ChangeoverMinutes is { } c and >= 0) return (c, "Config");
        var gaps = new List<double>();
        foreach (var day in rows.Where(r => MachineDashboardCalculator.Done.Contains(r.Source.Status) && Duration(r.Source) is not null)
                     .GroupBy(r => (r.Machine, r.Day)))
        {
            var sessions = day.Select(r => (From: r.Source.Start!.Value, To: r.Source.End!.Value)).OrderBy(x => x.From).ToList();
            for (var i = 1; i < sessions.Count; i++)
            {
                var gap = (sessions[i].From - sessions[i - 1].To).TotalMinutes;
                if (gap is > -5 and < 15) gaps.Add(Math.Max(0, gap));
            }
        }
        return gaps.Count >= 10 ? (Math.Round(Median(gaps), 1), "History") : (FallbackChangeover, "Fallback");
    }

    /// <summary>Groups from config (machines not in any group are their own group), shifts from config or the export.</summary>
    private static List<MachineSetup> Machines(List<Row> rows, ForecastOptions options)
    {
        var groupOf = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        var order = new List<string>();
        foreach (var (group, machines) in options.Groups)
            foreach (var m in machines)
                if (groupOf.TryAdd(m, group)) order.Add(m);
        foreach (var m in rows.Select(r => r.Machine).Distinct().Order())
            if (!groupOf.ContainsKey(m)) { groupOf[m] = m; order.Add(m); }

        var setups = order.Select(m =>
        {
            var hasData = rows.Any(r => r.Machine == m);
            var limit = options.MachineNewPatientLimit.TryGetValue(m, out var l) ? l : options.NewPatientLimit;
            if (options.Shifts.TryGetValue(m, out var text) && TryShift(text, out var s, out var e))
                return new MachineSetup(m, groupOf[m], s, e, "Config", limit, hasData);
            var windows = FinishedDays(rows.Where(r => r.Machine == m))
                .Select(g => MachineDashboardCalculator.OperatingWindow(g.Select(r => r.Source).ToList()))
                .Where(w => w is not null).Select(w => w!.Value).ToList();
            if (windows.Count == 0) return new MachineSetup(m, groupOf[m], null, null, "None", limit, hasData);
            var start = Round15(Median(windows.Select(w => w.From.TimeOfDay.TotalMinutes)));
            var end = Round15(Median(windows.Select(w => w.To.TimeOfDay.TotalMinutes)));
            return new MachineSetup(m, groupOf[m], start, end, "History", limit, hasData);
        }).ToList();
        // One stable number per group for both endpoints: groups with data first, each in config order.
        var groupOrder = setups.GroupBy(x => x.Group).OrderBy(g => g.Any(x => x.HasData) ? 0 : 1).Select(g => g.Key).ToList();
        return setups.Select(x => x with { GroupIndex = groupOrder.IndexOf(x.Group) }).ToList();
    }

    public static bool TryShift(string text, out TimeOnly start, out TimeOnly end)
    {
        start = end = default;
        var parts = text.Split('-', StringSplitOptions.TrimEntries);
        return parts.Length == 2 && TimeOnly.TryParse(parts[0], out start) && TimeOnly.TryParse(parts[1], out end) && end > start;
    }

    private static TimeOnly Round15(double minutes) => TimeOnly.FromTimeSpan(TimeSpan.FromMinutes(Math.Round(minutes / 15) * 15));

    /// <summary>
    /// Daily exit rate: a patient whose last day is before <paramref name="end"/> finished; exposure = their days before
    /// it. Per category the rate is pulled toward the pooled one by <paramref name="shrink"/> patient-days.
    /// </summary>
    private static (double Pooled, Dictionary<string, SegmentRate> Segments) Rates(IEnumerable<Row> rows, DateOnly end, double shrink)
    {
        var patients = rows.GroupBy(r => r.PatientId)
            .Select(g => (Category: PatientCategory.Of(g.Select(r => r.Activity).ToHashSet()), Days: g.Select(r => r.Day).Distinct().ToList()))
            .ToList();
        int Exits(IEnumerable<(string, List<DateOnly> Days)> ps) => ps.Count(p => p.Days.Max() < end);
        int Exposure(IEnumerable<(string, List<DateOnly> Days)> ps) => ps.Sum(p => p.Days.Count(d => d < end));

        var (exits, exposure) = (Exits(patients), Exposure(patients));
        var pooled = exposure > 0 && exits > 0 ? Math.Clamp((double)exits / exposure, 0.01, 0.6) : FallbackRate;
        var segments = PatientCategory.All.ToDictionary(c => c, c =>
        {
            var ps = patients.Where(p => p.Category == c).ToList();
            var (x, e) = (Exits(ps), Exposure(ps));
            var rate = Math.Clamp((x + shrink * pooled) / (e + shrink), 0.01, 0.6);
            return new SegmentRate(c, Math.Round(rate, 4), ps.Count, x, e);
        });
        return (pooled, segments);
    }

    /// <summary>
    /// Holds out the export's last <see cref="ForecastOptions.BacktestDays"/> days: fits the rates on the days before,
    /// then predicts how many of the cut-off day's patients still come on each machine and day, against what happened.
    /// </summary>
    private static Backtest RunBacktest(List<Row> rows, ForecastOptions options)
    {
        var days = rows.Select(r => r.Day).Distinct().Order().ToList();
        if (days.Count < options.BacktestDays + 5) return new Backtest(null, 0, null, null, 0);
        var cutoff = days[^(options.BacktestDays + 1)];
        var before = rows.Where(r => r.Day <= cutoff).ToList();
        var (pooled, segments) = Rates(before, cutoff, options.ShrinkagePatientDays);

        var cohort = before.Where(r => r.Day == cutoff).GroupBy(r => r.PatientId).Select(g => new
        {
            Patient = g.Key,
            g.First().Machine,
            Category = PatientCategory.Of(before.Where(r => r.PatientId == g.Key).Select(r => r.Activity).ToHashSet()),
        }).ToList();
        var present = rows.Where(r => r.Day > cutoff).Select(r => (r.PatientId, r.Day)).ToHashSet();

        var later = days.Where(d => d > cutoff).ToList();
        double pooledErr = 0, segErr = 0, actualSum = 0;
        var n = 0;
        foreach (var machine in cohort.Select(c => c.Machine).Distinct())
        {
            var ps = cohort.Where(c => c.Machine == machine).ToList();
            for (var i = 0; i < later.Count; i++)
            {
                var actual = ps.Count(p => present.Contains((p.Patient, later[i])));
                var k = i + 1;
                var predPooled = ps.Count * Math.Pow(1 - pooled, k);
                var predSeg = ps.Sum(p => Math.Pow(1 - segments[p.Category].ExitRate, k));
                pooledErr += Math.Abs(predPooled - actual);
                segErr += Math.Abs(predSeg - actual);
                actualSum += actual;
                n++;
            }
        }
        return n == 0
            ? new Backtest(cutoff, later.Count, null, null, 0)
            : new Backtest(cutoff, later.Count, Math.Round(pooledErr / n, 2), Math.Round(segErr / n, 2), Math.Round(actualSum / n, 1));
    }

    /// <summary>The first <paramref name="count"/> working days on or after <paramref name="from"/>.</summary>
    public static List<DateOnly> WorkingDays(IWorkingCalendar calendar, DateOnly from, int count)
    {
        var result = new List<DateOnly>(count);
        for (var d = from; result.Count < count; d = d.AddDays(1))
            if (calendar.IsWorkingDay(d)) result.Add(d);
        return result;
    }

    /// <summary>Working days in (a, b]; 0 when b ≤ a.</summary>
    public static int WorkingDaysBetween(IWorkingCalendar calendar, DateOnly a, DateOnly b)
    {
        var n = 0;
        for (var d = a.AddDays(1); d <= b; d = d.AddDays(1))
            if (calendar.IsWorkingDay(d)) n++;
        return n;
    }

    /// <summary>An extra patient the suggestion adds: a new course starting on <paramref name="Start"/>, lasting <paramref name="Days"/>.</summary>
    public sealed record Extra(DateOnly Start, int Days, string Category);

    public static MachineForecastCellDto Cell(ForecastModel model, IReadOnlyList<PipelineStart> pipeline, IWorkingCalendar calendar,
        string machine, DateOnly day, Extra? extra = null)
    {
        var setup = model.Machine(machine);
        var shift = setup?.ShiftMinutes ?? 0;
        var limit = setup?.NewPatientLimit ?? 0;
        int booked = 0;
        double patients = 0, minutes = 0, fresh = 0, continuing = 0, fromPipeline = 0;
        var hasHorizon = model.BookedUntil.TryGetValue(machine, out var horizon);
        var isBooked = hasHorizon && day <= horizon;
        if (isBooked)
        {
            if (model.Booked.TryGetValue((machine, day), out var load))
                (booked, patients, minutes, fresh) = (load.Patients, load.Patients, load.Minutes, load.NewPatients);
        }
        else
        {
            if (hasHorizon && model.OnHorizon.TryGetValue(machine, out var on))
            {
                var k = WorkingDaysBetween(calendar, horizon, day);
                foreach (var p in on)
                {
                    var s = Math.Pow(1 - model.Rate(p.Category), k);
                    continuing += s;
                    minutes += s * model.DailyMinutes(p.Category, machine);
                }
            }
            foreach (var p in pipeline)
            {
                if (p.Machine != machine || p.Start > day || (hasHorizon && p.Start <= horizon)) continue;
                var j = WorkingDaysBetween(calendar, p.Start, day);
                var s = Math.Pow(1 - model.Rate(p.Category), j);
                fromPipeline += s;
                minutes += j == 0 ? model.NewPatientMinutes(machine) : s * model.DailyMinutes(p.Category, machine);
                if (j == 0) fresh += 1;
            }
            patients = continuing + fromPipeline;
        }
        if (extra is not null && day >= extra.Start)
        {
            var j = WorkingDaysBetween(calendar, extra.Start, day);
            if (j < extra.Days)
            {
                patients += 1;
                minutes += j == 0 ? model.NewPatientMinutes(machine) : model.DailyMinutes(extra.Category, machine);
                if (j == 0) fresh += 1;
            }
        }
        var hasData = setup?.HasData ?? false;
        return new MachineForecastCellDto(machine, day,
            Booked: booked,
            Continuing: Math.Round(continuing, 1),
            Pipeline: Math.Round(fromPipeline, 1),
            Patients: Math.Round(patients, 1),
            Minutes: Math.Round(minutes),
            ShiftMinutes: shift,
            Utilisation: shift > 0 ? Math.Round(minutes / shift, 3) : 0,
            NewPatients: Math.Round(fresh, 1),
            NewPatientLimit: limit,
            IsChallenging: limit > 0 && fresh > limit,
            IsEstimate: !isBooked,
            HasData: hasData && shift > 0);
    }

    public static MachineForecastDto Forecast(ForecastModel model, IReadOnlyList<PipelineStart> pipeline, IWorkingCalendar calendar,
        DateOnly asOf, DateOnly from, int days, ForecastOptions options)
    {
        var list = WorkingDays(calendar, from, days);
        var cells = model.Machines.SelectMany(m => list.Select(d => Cell(model, pipeline, calendar, m.Machine, d))).ToList();
        var loads = model.Machines.ToDictionary(m => m.Machine, m =>
        {
            var own = cells.Where(c => c.Machine == m.Machine).ToList();
            return new MachineLoadDto(m.Machine, Math.Round(own.Average(c => c.Utilisation), 3), Math.Round(own.Average(c => c.Patients), 1),
                own.Count(c => c.IsChallenging));
        });
        var groups = model.Machines.GroupBy(m => m.Group).Select(g =>
        {
            var withData = g.Where(m => m.HasData && m.ShiftMinutes > 0).Select(m => loads[m.Machine]).ToList();
            var most = withData.MaxBy(l => l.AverageUtilisation);
            var least = withData.MinBy(l => l.AverageUtilisation);
            var spread = withData.Count >= 2 ? Math.Round(most!.AverageUtilisation - least!.AverageUtilisation, 3) : 0;
            return new MachineGroupDto(g.Key, g.First().GroupIndex, g.Select(m => m.Machine).ToList(), g.Select(m => loads[m.Machine]).ToList(),
                spread, withData.Count >= 2 ? most!.Machine : null, withData.Count >= 2 ? least!.Machine : null,
                spread <= options.BalancedSpread, options.BalancedSpread);
        }).OrderBy(g => g.Index).ToList();   // groups without data last

        var bookedUntil = model.BookedUntil.Count > 0 ? model.BookedUntil.Values.Min() : (DateOnly?)null;
        return new MachineForecastDto(asOf, list[0], list[^1], list,
            model.Machines.Select(m => ToDto(m, model)).ToList(), groups, bookedUntil, cells, Assumptions(model, pipeline.Count));
    }

    public static MachineSetupDto ToDto(MachineSetup m, ForecastModel model) => new(m.Machine, m.Group, m.ShiftStart, m.ShiftEnd, m.ShiftSource,
        m.ShiftMinutes, m.NewPatientLimit, m.HasData, model.Changeover(m.Machine), m.GroupIndex);

    public static ForecastAssumptionsDto Assumptions(ForecastModel model, int pipelineCourses) => new(
        model.Method,
        Math.Round(model.PooledRate, 4),
        model.Segments.Values.Where(s => s.Patients > 0)
            .Select(s => new PatientSegmentDto(s.Category, s.ExitRate, model.CourseDays(s.Category), s.Patients, s.Exits)).ToList(),
        new BacktestDto(model.Backtest.Cutoff, model.Backtest.Days, model.Backtest.PooledError, model.Backtest.SegmentedError, model.Backtest.MeanActual),
        model.ActivityMinutes.OrderByDescending(a => a.Value.Samples)
            .Select(a => new ActivityMinutesDto(a.Key, a.Value.Minutes, a.Value.Samples, a.Value.Source)).ToList(),
        model.ChangeoverMinutes, model.ChangeoverSource, model.NewPatientActivities, pipelineCourses);

    /// <summary>
    /// Load per machine over a new course's days, the new patient included. Per machine also the new patients on the
    /// start day (the soft limit) and the first day from the start that stays within it.
    /// </summary>
    public static List<MachineSuggestionItemDto> Suggest(ForecastModel model, IReadOnlyList<PipelineStart> pipeline, IWorkingCalendar calendar,
        IReadOnlyList<(int Id, string Name)> machines, DateOnly start, int courseDays, string category)
    {
        var window = WorkingDays(calendar, start, courseDays);
        var extra = new Extra(window[0], courseDays, category);
        var items = machines.Select(m =>
        {
            var setup = model.Machine(m.Name);
            var group = setup?.Group ?? m.Name;
            if (setup is not { HasData: true } || setup.ShiftMinutes <= 0)
                return new MachineSuggestionItemDto(m.Id, m.Name, group, setup?.GroupIndex, null, null, null, null, setup?.NewPatientLimit ?? 0, false, null, false);
            var cells = window.Select(d => Cell(model, pipeline, calendar, m.Name, d, extra)).ToList();
            var first = cells[0];
            DateOnly? calm = null;
            foreach (var d in WorkingDays(calendar, window[0], 15))
            {
                var c = Cell(model, pipeline, calendar, m.Name, d);
                if (c.NewPatients + 1 <= setup.NewPatientLimit) { calm = d; break; }
            }
            return new MachineSuggestionItemDto(m.Id, m.Name, group, setup.GroupIndex,
                Math.Round(cells.Average(c => c.Utilisation), 3), cells.Max(c => c.Utilisation), Math.Round(cells.Average(c => c.Patients), 1),
                first.NewPatients, setup.NewPatientLimit, first.IsChallenging, calm, false);
        }).ToList();

        // Least loaded machine per group, when the group has at least two machines with data to choose from.
        foreach (var g in items.Where(i => i.AverageUtilisation is not null).GroupBy(i => i.Group).Where(g => g.Count() >= 2))
        {
            var best = g.MinBy(i => i.AverageUtilisation)!;
            items[items.IndexOf(best)] = best with { IsRecommended = true };
        }
        return items.OrderBy(i => i.Group).ThenBy(i => i.AverageUtilisation ?? double.MaxValue).ThenBy(i => i.Name).ToList();
    }

    private static double Median(IEnumerable<double> values)
    {
        var s = values.Order().ToList();
        if (s.Count == 0) return 0;
        return s.Count % 2 == 1 ? s[s.Count / 2] : (s[s.Count / 2 - 1] + s[s.Count / 2]) / 2;
    }
}
