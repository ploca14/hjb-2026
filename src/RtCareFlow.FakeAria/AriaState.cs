using System.Globalization;
using System.Text;
using System.Text.RegularExpressions;

namespace RtCareFlow.FakeAria;

public sealed class FakeAriaOptions
{
    /// <summary>MOÚ challenge pack root (07-rt-careflow). Relative paths resolve against the content root.</summary>
    public string PackPath { get; set; } = "../../07-rt-careflow";
    public int MinLatencyMs { get; set; } = 200;
    public int MaxLatencyMs { get; set; } = 800;
    /// <summary>Unknown PatientIds shaped like a Czech birth number (9–10 digits) are registered on first use,
    /// as if the CT simulator had created them in ARIA. Others get "No Patient Record exists…".</summary>
    public bool AutoRegisterBirthNumbers { get; set; } = true;
    /// <summary>Unknown DoctorIds are registered on first use (our users' ExternalIds are not in the pack).</summary>
    public bool AutoRegisterDoctors { get; set; } = true;
    public string HospitalName { get; set; } = "MOU";
    public string DepartmentName { get; set; } = "Radioterapie";
    public int MaxLoggedRequests { get; set; } = 300;
}

public sealed class AriaPatient
{
    public required string Id { get; init; }
    public string LastName { get; set; } = "";
    public string FirstName { get; set; } = "";
    public bool IsActive { get; set; } = true;
    public string Source { get; set; } = "pack";
}

public sealed class AriaDoctor
{
    public required string Id { get; init; }
    public bool IsOncologist { get; set; }
    public bool IsActive { get; set; } = true;
    public string Source { get; set; } = "seed";
}

public sealed class AriaAssignment
{
    public required string PatientId { get; init; }
    public required string DoctorId { get; init; }
    public bool IsOncologist { get; set; }
    public bool IsPrimary { get; set; }
    public string? Comment { get; set; }
    public string? AreaName { get; set; }
    public string TimeStamp { get; set; } = "";
    public DateTime UpdatedAt { get; set; }
}

public sealed record AriaCourse(string PatientId, string CourseId, DateOnly? StartDate, bool Planned);

public sealed record AriaAppointment(string Uid, string PatientId, string MachineId, string ActivityName, string ActivityStatus,
    DateTime ScheduledStart, DateTime ScheduledEnd);

public sealed record LoggedRequest(long Id, DateTime At, string RequestType, int StatusCode, string Result, int LatencyMs,
    string Body, bool FailMode);

/// <summary>In-memory ARIA: patients, doctors, assignments, courses, machine appointments, request log.</summary>
public sealed partial class AriaState
{
    private readonly Lock _lock = new();
    private readonly LinkedList<LoggedRequest> _log = new();
    private long _nextLogId;
    private readonly FakeAriaOptions _options;

    public Dictionary<string, AriaPatient> Patients { get; } = new(StringComparer.OrdinalIgnoreCase);
    public Dictionary<string, AriaDoctor> Doctors { get; } = new(StringComparer.OrdinalIgnoreCase);
    public List<AriaAssignment> Assignments { get; } = [];
    public List<AriaCourse> Courses { get; } = [];
    public List<AriaAppointment> Appointments { get; } = [];
    public HashSet<string> Machines { get; } = new(StringComparer.OrdinalIgnoreCase);
    public bool FailMode { get; set; }
    public string SeedInfo { get; private set; } = "";

    public AriaState(FakeAriaOptions options) => _options = options;

    public Lock Sync => _lock;

    public void Log(string type, int status, string result, int latencyMs, string body)
    {
        lock (_lock)
        {
            _log.AddFirst(new LoggedRequest(++_nextLogId, DateTime.UtcNow, type, status, result, latencyMs,
                body.Length > 4000 ? body[..4000] + "…" : body, FailMode));
            while (_log.Count > _options.MaxLoggedRequests) _log.RemoveLast();
        }
    }

    public List<LoggedRequest> Requests(long afterId = 0)
    {
        lock (_lock) return _log.Where(r => r.Id > afterId).ToList();
    }

    public static string NewTimeStamp() => Convert.ToBase64String(BitConverter.GetBytes(DateTime.UtcNow.Ticks));

    // ---- seeding from the pack -------------------------------------------------------------------

    [GeneratedRegex(@"\(\s*(\d+)\s*,\s*'(\d{9,10})'\s*,\s*N'([^']*)'\s*,\s*N'([^']*)'")]
    private static partial Regex PatientRow();

    [GeneratedRegex(@"\(\s*(\d+)\s*,\s*(\d+)\s*,\s*N'(C[^']*)'\s*,(.*)\)")]
    private static partial Regex SeriesRow();

    [GeneratedRegex(@"\(\s*(\d+)\s*,\s*(\d+)\s*,\s*N'(C[^']*)'\s*,\s*[^,]+,\s*[^,]+,\s*[^,]+,\s*(\d)")]
    private static partial Regex CourseRow();

    [GeneratedRegex(@"'(\d{4}-\d{2}-\d{2})'")]
    private static partial Regex DateLiteral();

    /// <summary>Demo only: the same Czech surnames the app lays over the pack's patients (DemoNames.json).</summary>
    private void ApplyDemoNames()
    {
        using var stream = typeof(AriaState).Assembly.GetManifestResourceStream("DemoNames.json");
        if (stream is null) return;
        var patients = System.Text.Json.JsonDocument.Parse(stream).RootElement.GetProperty("patients");
        foreach (var e in patients.EnumerateArray())
        {
            if (Patients.TryGetValue(e.GetProperty("birthNumber").GetString()!, out var p) && p.LastName == e.GetProperty("from").GetString())
                p.LastName = e.GetProperty("to").GetString()!;
        }
    }

    public void Seed(string packPath, ILogger log)
    {
        var info = new List<string>();
        try
        {
            var migration = Path.Combine(packPath, "2. migrace do mssql");
            var legacyPatientIds = new Dictionary<string, string>();
            var patientsFile = Path.Combine(migration, "Naplneni pacientu.txt");
            if (File.Exists(patientsFile))
            {
                foreach (Match m in PatientRow().Matches(File.ReadAllText(patientsFile, Encoding.UTF8)))
                {
                    legacyPatientIds[m.Groups[1].Value] = m.Groups[2].Value;
                    Patients[m.Groups[2].Value] = new AriaPatient { Id = m.Groups[2].Value, LastName = m.Groups[3].Value, FirstName = m.Groups[4].Value };
                }
            }

            // Courses: Kurz → Serie → Pacient.
            var seriesPatient = new Dictionary<string, (string PatientId, DateOnly? Start)>();
            var seriesFile = Path.Combine(migration, "Naplneni sérií.txt");
            if (File.Exists(seriesFile))
            {
                foreach (Match m in SeriesRow().Matches(File.ReadAllText(seriesFile, Encoding.UTF8)))
                {
                    if (!legacyPatientIds.TryGetValue(m.Groups[2].Value, out var bn)) continue;
                    var dates = DateLiteral().Matches(m.Groups[4].Value);
                    DateOnly? start = dates.Count > 0 && DateOnly.TryParse(dates[0].Groups[1].Value, CultureInfo.InvariantCulture, out var d) ? d : null;
                    seriesPatient[m.Groups[1].Value] = (bn, start);
                }
            }
            var coursesFile = Path.Combine(migration, "Naplneni kurzu.txt");
            if (File.Exists(coursesFile))
            {
                foreach (Match m in CourseRow().Matches(File.ReadAllText(coursesFile, Encoding.UTF8)))
                {
                    if (!seriesPatient.TryGetValue(m.Groups[2].Value, out var sp)) continue;
                    Courses.Add(new AriaCourse(sp.PatientId, m.Groups[3].Value, sp.Start, m.Groups[4].Value == "1"));
                }
            }

            // Patients announced by external systems (intake samples).
            var intakeDir = Path.Combine(packPath, "5. pacienti z externich systemu");
            if (Directory.Exists(intakeDir))
            {
                foreach (var csv in Directory.GetFiles(intakeDir, "*.csv"))
                {
                    foreach (var line in File.ReadLines(csv, Encoding.UTF8).Skip(1))
                    {
                        var c = line.TrimStart('﻿').Split(';');
                        if (c.Length >= 3 && Regex.IsMatch(c[0], @"^\d{9,10}$"))
                            Patients.TryAdd(c[0], new AriaPatient { Id = c[0], LastName = c[1], FirstName = c[2], Source = "pack-intake" });
                    }
                }
            }

            ApplyDemoNames();

            // Machine appointments from the LU export.
            var activity = Path.Combine(packPath, "6. pacienti LU", "PatientActivity.csv");
            if (File.Exists(activity))
            {
                string[]? header = null;
                var n = 0;
                foreach (var raw in File.ReadLines(activity, Encoding.UTF8))
                {
                    var cols = raw.TrimStart('﻿').Split(',');
                    if (header is null) { header = cols; continue; }
                    string Col(string name) { var i = Array.IndexOf(header, name); return i >= 0 && i < cols.Length ? cols[i].Trim() : ""; }
                    if (!DateTime.TryParseExact(Col("AppointmentDateTime"), "M/d/yyyy h:mm:ss tt", CultureInfo.InvariantCulture, DateTimeStyles.None, out var appt)) continue;
                    var end = DateTime.TryParseExact(Col("ActivityEndDateTime"), "M/d/yyyy h:mm:ss tt", CultureInfo.InvariantCulture, DateTimeStyles.None, out var e) && e > appt ? e : appt.AddMinutes(15);
                    var machine = Col("MachineId");
                    Machines.Add(machine);
                    Appointments.Add(new AriaAppointment($"APPT{++n:00000}", Col("DimPatientID"), machine, Col("ActivityNameENU"), Col("AppointmentStatus"), appt, end));
                }
            }
            info.Add($"{Patients.Count} pacientů, {Courses.Count} kurzů, {Appointments.Count} termínů na {Machines.Count} přístrojích");
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            info.Add("Seed z balíčku selhal: " + ex.GetType().Name);
        }
        if (Patients.Count == 0) info.Add($"Balíček nenalezen ({packPath}) – stav je prázdný.");
        SeedInfo = string.Join(" · ", info);
        log.LogInformation("Fake ARIA seeded: {Info}", SeedInfo);
    }
}
