using System.Globalization;
using System.Text;
using Microsoft.Extensions.Options;
using RtCareFlow.App.Domain;

namespace RtCareFlow.App.Dashboard;

public sealed class DashboardOptions
{
    public string PatientActivityPath { get; set; } = "07-rt-careflow/6. pacienti LU/PatientActivity.csv";
    /// <summary>ActivityNameENU lookup; default = ActivityNameENU.csv next to PatientActivity.csv.</summary>
    public string? ActivityLookupPath { get; set; }
}

/// <summary>One row of PatientActivity.csv (ARIA machine appointment export).</summary>
public sealed record PatientActivity(DateTime Appointment, DateTime? Start, DateTime? End, string Activity, string PatientId,
    string Status, string Machine);

/// <summary>LU1–LU5 indicators per machine and day (definitions from "ActivityNameENU - popis.docx").</summary>
public static class MachineDashboardCalculator
{
    public static readonly string[] Machines = ["LU1", "LU2", "LU3", "LU4", "LU5"];

    public static readonly IReadOnlyList<DashboardMetricDto> Metrics =
    [
        new("treatedPatients", "Počet ozařovaných pacientů", "pacientů"),
        new("operatingHours", "Provozní doba přístroje", "h"),
        new("interrupted", "Počet přerušených pacientů", "pacientů"),
        new("stereotactic", "Počet stereotaktických pacientů", "pacientů"),
        new("paediatric", "Počet dětských pacientů", "pacientů"),
        new("newSetups", "Počet nových nastavení", "pacientů"),
    ];

    public static readonly HashSet<string> Treatment =
    [
        "0_New Start CT", "1_New Start", "10_SBRT", "10_STX", "11_STX hlava", "2_Daily Treatment", "3_Boost Treatment",
        "4_ZMENA KURZU", "5_NESTANDARDNI FRAKCIONACE", "8_ RT DETI", "9_PREPLANOVANY PAC.", "90_TBI",
    ];
    public static readonly HashSet<string> NewSetup = ["0_New Start CT", "1_New Start"];
    public static readonly HashSet<string> Paediatric = ["8_ RT DETI"];
    public static readonly HashSet<string> Stereotactic = ["10_SBRT", "10_STX", "11_STX hlava"];
    public const string Break = "Patient On Break";

    public static MachineDashboardDto Compute(IReadOnlyList<PatientActivity> rows, DateOnly date, ISet<string>? knownActivities = null)
    {
        var days = Enumerable.Range(-2, 5).Select(date.AddDays).ToList();
        var relevant = rows.Where(r => r.Status != "Cancelled" && (knownActivities is null || knownActivities.Contains(r.Activity)))
            .ToLookup(r => (r.Machine, DateOnly.FromDateTime(r.Appointment)));

        var cells = new List<MachineDayCellDto>();
        foreach (var machine in Machines)
        foreach (var day in days)
        {
            var list = relevant[(machine, day)].ToList();
            int Patients(ISet<string> acts) => list.Where(r => acts.Contains(r.Activity)).Select(r => r.PatientId).Distinct().Count();
            var treatment = list.Where(r => Treatment.Contains(r.Activity)).ToList();
            cells.Add(new MachineDayCellDto(machine, day,
                TreatedPatients: Patients(Treatment),
                OperatingHours: OperatingHours(treatment),
                Interrupted: list.Where(r => r.Activity == Break).Select(r => r.PatientId).Distinct().Count(),
                Stereotactic: Patients(Stereotactic),
                Paediatric: Patients(Paediatric),
                NewSetups: Patients(NewSetup)));
        }
        return new MachineDashboardDto(date, days, Machines, Metrics, cells);
    }

    /// <summary>First activity start → last activity end; appointment times when the day has no actuals (future days).</summary>
    public static double OperatingHours(IReadOnlyList<PatientActivity> treatment)
    {
        if (treatment.Count == 0) return 0;
        var actual = treatment.Where(r => r.Start is not null).ToList();
        DateTime from, to;
        if (actual.Count > 0)
        {
            from = actual.Min(r => r.Start!.Value);
            to = actual.Max(r => r.End ?? r.Start!.Value);
        }
        else
        {
            from = treatment.Min(r => r.Appointment);
            to = treatment.Max(r => r.Appointment);
        }
        return Math.Round((to - from).TotalHours, 2);
    }

    /// <summary>Default centre day: Today when there is data within ±2 days, else the latest day in the file.</summary>
    public static DateOnly DefaultDate(IReadOnlyList<PatientActivity> rows, DateOnly today)
    {
        if (rows.Count == 0) return today;
        var dates = rows.Select(r => DateOnly.FromDateTime(r.Appointment)).ToHashSet();
        return Enumerable.Range(-2, 5).Any(d => dates.Contains(today.AddDays(d))) ? today : dates.Max();
    }

    private static readonly string[] DateFormats = ["M/d/yyyy h:mm:ss tt", "M/d/yyyy H:mm:ss", "M/d/yyyy h:mm tt"];

    public static List<PatientActivity> Parse(IEnumerable<string> lines)
    {
        var result = new List<PatientActivity>();
        string[]? header = null;
        foreach (var raw in lines)
        {
            var line = raw.TrimStart('﻿');
            if (string.IsNullOrWhiteSpace(line)) continue;
            var cols = line.Split(',');
            if (header is null) { header = cols.Select(c => c.Trim()).ToArray(); continue; }
            string Col(string name) { var i = Array.IndexOf(header, name); return i >= 0 && i < cols.Length ? cols[i].Trim() : ""; }
            if (!TryDate(Col("AppointmentDateTime"), out var appt)) continue;
            var machine = Col("MachineId");
            var us = machine.LastIndexOf('_');
            result.Add(new PatientActivity(appt,
                TryDate(Col("ActivityStartDateTime"), out var s) ? s : null,
                TryDate(Col("ActivityEndDateTime"), out var e) ? e : null,
                Col("ActivityNameENU"), Col("DimPatientID"), Col("AppointmentStatus"),
                us >= 0 ? machine[(us + 1)..] : machine));
        }
        return result;
    }

    private static bool TryDate(string s, out DateTime d) =>
        DateTime.TryParseExact(s, DateFormats, CultureInfo.InvariantCulture, DateTimeStyles.None, out d);
}

/// <summary>Loads PatientActivity.csv (cached until the file changes) and computes the dashboard.</summary>
public sealed class MachineDashboardService(IOptions<DashboardOptions> options, IAppClock clock, ILogger<MachineDashboardService> log)
{
    private readonly Lock _lock = new();
    private (DateTime Stamp, List<PatientActivity> Rows, HashSet<string>? Known)? _cache;

    public MachineDashboardDto Get(DateOnly? date)
    {
        var (rows, known) = Load();
        return MachineDashboardCalculator.Compute(rows, date ?? MachineDashboardCalculator.DefaultDate(rows, clock.Today), known);
    }

    private (List<PatientActivity>, HashSet<string>?) Load()
    {
        var path = options.Value.PatientActivityPath;
        if (!File.Exists(path))
        {
            log.LogWarning("PatientActivity.csv not found at {Path}", path);
            return ([], null);
        }
        var stamp = File.GetLastWriteTimeUtc(path);
        lock (_lock)
        {
            if (_cache is { } c && c.Stamp == stamp) return (c.Rows, c.Known);
            var rows = MachineDashboardCalculator.Parse(File.ReadLines(path, Encoding.UTF8));
            var lookupPath = options.Value.ActivityLookupPath ?? Path.Combine(Path.GetDirectoryName(path) ?? ".", "ActivityNameENU.csv");
            HashSet<string>? known = File.Exists(lookupPath)
                ? File.ReadLines(lookupPath, Encoding.UTF8).Skip(1).Select(l => l.TrimStart('﻿').Trim()).Where(l => l.Length > 0).ToHashSet()
                : null;
            _cache = (stamp, rows, known);
            log.LogInformation("Loaded {Count} machine activities", rows.Count);
            return (rows, known);
        }
    }
}
