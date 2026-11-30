using System.Text;
using System.Text.Json;
using System.Security.Cryptography;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using RtCareFlow.App.Data;
using RtCareFlow.App.Domain;

namespace RtCareFlow.App.Dashboard;

public sealed class DashboardOptions
{
    public string PatientActivityPath { get; set; } = "07-rt-careflow/6. pacienti LU/PatientActivity.csv";
    public string IncomingActivityPath { get; set; } = "./data/aria-activity/incoming.ndjson";
    public Dictionary<string, string> ApiKeys { get; set; } = [];
    /// <summary>ActivityNameENU lookup; default = ActivityNameENU.csv next to <see cref="PatientActivityPath"/>.</summary>
    public string? ActivityLookupPath { get; set; }
    /// <summary>
    /// Where Import → ARIA keeps an uploaded export (PatientActivity.csv) and archives the ones it replaced. While a file
    /// is there the dashboard reads it instead of <see cref="PatientActivityPath"/> (the pack, read-only in Docker).
    /// </summary>
    public string UploadFolder { get; set; } = "./data/aria-activity";

    public string UploadedPath => Path.Combine(UploadFolder, "PatientActivity.csv");
    /// <summary>Load forecast and machine suggestion (MachineForecast.cs).</summary>
    public ForecastOptions Forecast { get; set; } = new();
}

/// <summary>One row of PatientActivity.csv (ARIA machine appointment export).</summary>
/// <param name="Machine">The export's machine without its type prefix ("TrueBeam_LU3" → "LU3").</param>
/// <param name="MachineExternalId">The export's machine id as it is ("TrueBeam_LU3"), matched to Machines.ExternalId.</param>
public sealed record PatientActivity(DateTime Appointment, DateTime? Start, DateTime? End, string Activity, string PatientId,
    string Status, string Machine, string MachineExternalId = "");

/// <summary>A machine with an ARIA id (Machine.ExternalId, Správa → Číselníky).</summary>
public sealed record DashboardMachine(string ExternalId, string Name, bool IsActive);

/// <summary>LU1–LU5 indicators per machine and day (definitions from "ActivityNameENU - popis.docx").</summary>
public static class MachineDashboardCalculator
{
    /// <summary>Columns when no machine has an ARIA id yet (plus any machine found in the data).</summary>
    public static readonly string[] DefaultMachines = ["LU1", "LU2", "LU3", "LU4", "LU5"];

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
    /// <summary>Appointment statuses that mean the treatment already happened; the rest (Open, In Progress) are still to go.</summary>
    public static readonly HashSet<string> Done = ["Completed", "Pt. CompltFinish"];

    /// <param name="machines">Machines with an ARIA id. A row's MachineId is matched to Machine.ExternalId (ignoring case) and
    /// shown under that machine's name; without a match the part after the last '_' is the name ("TrueBeam_LU1" → "LU1").
    /// Columns: the active machines with an ARIA id (else <see cref="DefaultMachines"/>) plus every machine in the data.</param>
    public static MachineDashboardDto Compute(IReadOnlyList<PatientActivity> rows, DateOnly date, ISet<string>? knownActivities = null,
        IReadOnlyList<DashboardMachine>? machines = null)
    {
        var nameOf = MachineNames(machines ?? []);
        var days = Enumerable.Range(-2, 5).Select(date.AddDays).ToList();
        var relevant = rows.Where(r => r.Status != "Cancelled" && (knownActivities is null || knownActivities.Contains(r.Activity)))
            .ToLookup(r => (nameOf(AriaId(r)), DateOnly.FromDateTime(r.Appointment)));
        var columns = (machines is { Count: > 0 } ? machines.Where(m => m.IsActive).Select(m => m.Name) : DefaultMachines)
            .Concat(rows.Select(r => nameOf(AriaId(r))))
            .Where(n => n.Length > 0).Distinct().Order(StringComparer.OrdinalIgnoreCase).ToList();

        var cells = new List<MachineDayCellDto>();
        foreach (var machine in columns)
        foreach (var day in days)
        {
            var list = relevant[(machine, day)].ToList();
            int Patients(ISet<string> acts) => list.Where(r => acts.Contains(r.Activity)).Select(r => r.PatientId).Distinct().Count();
            var treatment = list.Where(r => Treatment.Contains(r.Activity)).ToList();
            var treated = Patients(Treatment);
            // A patient counts as done once every treatment row of theirs that day is done.
            var completed = treatment.GroupBy(r => r.PatientId).Count(g => g.All(r => Done.Contains(r.Status)));
            var window = OperatingWindow(treatment);
            cells.Add(new MachineDayCellDto(machine, day,
                TreatedPatients: treated,
                OperatingHours: window is { } w ? Math.Round((w.To - w.From).TotalHours, 2) : 0,
                Interrupted: list.Where(r => r.Activity == Break).Select(r => r.PatientId).Distinct().Count(),
                Stereotactic: Patients(Stereotactic),
                Paediatric: Patients(Paediatric),
                NewSetups: Patients(NewSetup),
                CompletedPatients: completed,
                RemainingPatients: treated - completed,
                FirstStart: window is { } a ? TimeOnly.FromDateTime(a.From) : null,
                LastEnd: window is { } b ? TimeOnly.FromDateTime(b.To) : null));
        }
        return new MachineDashboardDto(date, days, columns, Metrics, cells);
    }

    /// <summary>ARIA MachineId → machine name: by Machine.ExternalId (active machines win a tie), else the MachineId's suffix.</summary>
    public static Func<string, string> MachineNames(IEnumerable<DashboardMachine> machines)
    {
        var byExternalId = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        foreach (var m in machines.OrderByDescending(m => m.IsActive)) byExternalId.TryAdd(m.ExternalId.Trim(), m.Name);
        var cache = new Dictionary<string, string>();
        return id =>
        {
            if (cache.TryGetValue(id, out var name)) return name;
            name = byExternalId.TryGetValue(id.Trim(), out var n) ? n : SuffixName(id);
            cache[id] = name;
            return name;
        };
    }

    /// <summary>The row's ARIA MachineId: the export's id as it is, else the short name (rows built in code).</summary>
    public static string AriaId(PatientActivity r) => string.IsNullOrEmpty(r.MachineExternalId) ? r.Machine : r.MachineExternalId;

    /// <summary>"TrueBeam_LU1" → "LU1": the fallback when no machine has that ARIA id.</summary>
    public static string SuffixName(string machineId)
    {
        var id = machineId.Trim();
        var us = id.LastIndexOf('_');
        return us >= 0 ? id[(us + 1)..] : id;
    }

    /// <summary>
    /// First activity start → last activity end of the day. Per row, actual times are used only when they are plausible
    /// (same day, within 3 h of the appointment, activity under 2 h); otherwise the appointment time (future days).
    /// 00:00 appointments are placeholders and ignored.
    /// </summary>
    public static double OperatingHours(IReadOnlyList<PatientActivity> treatment) =>
        OperatingWindow(treatment) is { } w ? Math.Round((w.To - w.From).TotalHours, 2) : 0;

    /// <summary>The machine's day as first start → last end, by the same rules as <see cref="OperatingHours"/>; null without treatment.</summary>
    public static (DateTime From, DateTime To)? OperatingWindow(IReadOnlyList<PatientActivity> treatment)
    {
        if (treatment.Count == 0) return null;
        DateTime? from = null, to = null;
        foreach (var r in treatment)
        {
            var start = r.Start is { } s && s.Date == r.Appointment.Date && Math.Abs((s - r.Appointment).TotalHours) <= 3 ? s : r.Appointment;
            if (start.TimeOfDay == TimeSpan.Zero) continue; // 00:00 = unscheduled placeholder in the export
            var end = r.End is { } e && e >= start && (e - start).TotalHours <= 2 ? e : start;
            if (from is null || start < from) from = start;
            if (to is null || end > to) to = end;
        }
        return from is null ? null : (from.Value, to!.Value);
    }

    /// <summary>Default centre day: Today when there is data within ±2 days, else the latest day in the file.</summary>
    public static DateOnly DefaultDate(IReadOnlyList<PatientActivity> rows, DateOnly today)
    {
        if (rows.Count == 0) return today;
        var dates = rows.Select(r => DateOnly.FromDateTime(r.Appointment)).ToHashSet();
        return Enumerable.Range(-2, 5).Any(d => dates.Contains(today.AddDays(d))) ? today : dates.Max();
    }

    /// <summary>Parses the export, leaving out unreadable lines (format: <see cref="PatientActivityCsv"/>).</summary>
    public static List<PatientActivity> Parse(IEnumerable<string> lines) => PatientActivityCsv.Parse(lines).Rows;
}

/// <summary>
/// Loads PatientActivity.csv (cached until the file changes) and computes the dashboard, naming the machines by their
/// ARIA id (Machine.ExternalId), read on every call so an edit in Správa → Číselníky shows at once.
/// </summary>
public sealed class MachineDashboardService(
    IOptions<DashboardOptions> options, IAppClock clock, IServiceScopeFactory scopes, ILogger<MachineDashboardService> log)
{
    private readonly Lock _lock = new();
    private (string Path, string Stamp, List<PatientActivity> Rows, HashSet<string>? Known)? _cache;

    public async Task<MachineDashboardDto> GetAsync(DateOnly? date, CancellationToken ct = default)
    {
        var (rows, known) = Load();
        var machines = await MachinesAsync(ct);
        return MachineDashboardCalculator.Compute(rows, date ?? MachineDashboardCalculator.DefaultDate(rows, clock.Today), known, machines);
    }

    private async Task<List<DashboardMachine>> MachinesAsync(CancellationToken ct)
    {
        await using var scope = scopes.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        return await db.Machines.AsNoTracking().Where(m => m.ExternalId != null).OrderBy(m => m.Id)
            .Select(m => new DashboardMachine(m.ExternalId!, m.Name, m.IsActive)).ToListAsync(ct);
    }

    /// <summary>The parsed export and the known activity names (null when the lookup file is missing).</summary>
    public (IReadOnlyList<PatientActivity> Rows, ISet<string>? Known) Activities() => Load();

    /// <summary>The uploaded export when there is one (Import → ARIA), else the configured file (the pack's).</summary>
    public (string Path, bool Uploaded) ActiveFile()
    {
        var uploaded = options.Value.UploadedPath;
        return File.Exists(uploaded) ? (uploaded, true) : (options.Value.PatientActivityPath, false);
    }

    /// <summary>The rows the dashboard computes from right now.</summary>
    public IReadOnlyList<PatientActivity> Rows() => Load().Rows;

    private (List<PatientActivity> Rows, HashSet<string>? Known) Load()
    {
        var (path, _) = ActiveFile();
        var incoming = options.Value.IncomingActivityPath;
        var stamp = Stamp(path) + "|" + Stamp(incoming);
        lock (_lock)
        {
            if (_cache is { } c && c.Path == path && c.Stamp == stamp) return (c.Rows, c.Known);
            var rows = File.Exists(path) ? MachineDashboardCalculator.Parse(File.ReadLines(path, Encoding.UTF8)) : [];
            if (File.Exists(incoming))
            {
                foreach (var line in File.ReadLines(incoming, Encoding.UTF8))
                {
                    try
                    {
                        if (JsonSerializer.Deserialize<PatientActivityRequest>(line, JsonSerializerOptions.Web) is { } row)
                            rows.Add(row.ToActivity());
                    }
                    catch (JsonException) { /* Ignore a malformed persisted line; never log patient data. */ }
                }
            }
            if (rows.Count == 0 && !File.Exists(path)) log.LogWarning("PatientActivity.csv not found at {Path}", path);
            // The activity list: a configured file, else ActivityNameENU.csv next to the export, else the list built into
            // the app (the pack's file). An uploaded export comes without one.
            var lookupPath = options.Value.ActivityLookupPath
                ?? Path.Combine(Path.GetDirectoryName(options.Value.PatientActivityPath) ?? ".", "ActivityNameENU.csv");
            HashSet<string>? known = ParseLookup(File.Exists(lookupPath) ? File.ReadLines(lookupPath, Encoding.UTF8) : ReadEmbeddedLookup());
            _cache = (path, stamp, rows, known);
            log.LogInformation("Loaded {Count} machine activities", rows.Count);
            return (rows, known);
        }
    }

    private static HashSet<string> ParseLookup(IEnumerable<string> lines) =>
        lines.Skip(1).Select(l => l.TrimStart('\uFEFF').Trim()).Where(l => l.Length > 0).ToHashSet();

    private static IEnumerable<string> ReadEmbeddedLookup()
    {
        using var stream = typeof(MachineDashboardService).Assembly.GetManifestResourceStream("ActivityNameENU.csv")
            ?? throw new InvalidOperationException("ActivityNameENU.csv resource missing");
        using var reader = new StreamReader(stream, Encoding.UTF8);
        return reader.ReadToEnd().Split('\n').Select(l => l.TrimEnd('\r'));
    }

    private static string Stamp(string path) => File.Exists(path)
        ? $"{File.GetLastWriteTimeUtc(path).Ticks}:{new FileInfo(path).Length}"
        : "missing";

    public static bool IsValidApiKey(string? presented, IReadOnlyDictionary<string, string> keys)
    {
        if (string.IsNullOrEmpty(presented)) return false;
        var given = Encoding.UTF8.GetBytes(presented);
        return keys.Values.Any(key => !string.IsNullOrEmpty(key) &&
            CryptographicOperations.FixedTimeEquals(given, Encoding.UTF8.GetBytes(key)));
    }
}
