using System.Diagnostics;
using System.Globalization;
using Microsoft.VisualBasic.FileIO;

namespace RtCareFlow.App.Legacy;

public sealed partial class LegacyImporter
{
    private sealed record AccessSnapshot(
        LegacyData Data, HashSet<int> SeriesIds, HashSet<int> CourseIds, List<AccessIssue> Issues);
    private sealed record AccessIssue(string Table, int Id, string Rule, string Detail);

    private static async Task<AccessSnapshot> ReadAccessAsync(string path, CancellationToken ct)
    {
        var physicians = await Export("TBL_Lekar", r => Person(r, "ID_lekar"));
        var physicists = await Export("TBL_Fyzik", r => Person(r, "ID_fyzik"));
        var sites = await Export("TBL_Lokalita", r => Lookup(r, "ID_lokalita"));
        var techniques = await Export("TBL_Technika", r => Lookup(r, "ID_technika") with
        {
            PlanningDays = Int(r, "PocetDnuPlanovani"),
            RequiresVerification = Bool(r, "Overeni"),
        });
        var machines = await Export("TBL_Urychlovac", r => Lookup(r, "ID_urychlovac"));

        var issues = new List<AccessIssue>();
        var allCourses = await Export("TBL_Kurz_nove_reseni", r => new LCourse(
            RequiredInt(r, "ID"), Int(r, "ID_Pacienta") ?? 0, r["Kurz"], Int(r, "ID_lokalita"),
            Int(r, "ID_technika"), Int(r, "ID_urychlovac"), Bool(r, "Naplanovano"), Bool(r, "Overeno"),
            true, CreatedAt(r), null));
        var coursesBySeries = allCourses.ToLookup(c => c.SeriesId);
        var source = await Export("TBL_Pacient_nove_reseni", r =>
        {
            var id = RequiredInt(r, "ID");
            var patient = new LPatient(id, r["RC"].Replace("/", "").Trim(), r["Prijmeni"].Trim(),
                r["Jmeno"].Trim(), CreatedAt(r), null);
            // The original schema stores the patient and series together. The series code is often blank.
            // Use the first numbered course's prefix before falling back to C1.
            var number = coursesBySeries[id].OrderBy(c => c.Id)
                .Select(c => ParseCourseCode(c.Name)?.Series).FirstOrDefault(n => n.HasValue) ?? 1;
            var code = Null(r["Kurz"]) ?? $"C{number}";
            var series = new LSeries(id, id, code, Int(r, "ID_fyzik_stazeno"), Int(r, "ID_lekar"),
                Day(r, "Zahajeni"), Day(r, "Zakresleno"), Int(r, "ID_fyzik"),
                Bool(r, "Archivovano"), Bool(r, "Odstraneno"), Null(r["Poznamka"]), CreatedAt(r), null)
            {
                CtSimulationDate = Day(r, "Simulace"),
            };
            return (patient, series);
        });

        var seriesIds = source.Select(s => s.series.Id).ToHashSet();
        var birthNumbers = new HashSet<string>(StringComparer.Ordinal);
        var patients = new List<LPatient>();
        var series = new List<LSeries>();
        foreach (var row in source.OrderBy(r => r.patient.Id))
        {
            var patient = row.patient;
            if (patient.BirthNumber.Length is < 9 or > 10 || !patient.BirthNumber.All(char.IsAsciiDigit)
                || patient.LastName.Length is 0 or > 100 || patient.FirstName.Length > 100)
            {
                issues.Add(new("AccessSeries", patient.Id, DataIssueRules.InvalidAccessPatient,
                    "Sérii nelze načíst. U pacienta chybí platné rodné číslo nebo příjmení."));
                continue;
            }

            if (!birthNumbers.Add(patient.BirthNumber))
            {
                issues.Add(new("AccessSeries", patient.Id, DataIssueRules.InvalidAccessPatient,
                    "Sérii nelze načíst. Rodné číslo je v Accessu uvedeno u více záznamů."));
                continue;
            }
            patients.Add(patient);
            series.Add(row.series);
        }

        var mappedIds = series.Select(s => s.Id).ToHashSet();
        var courses = new List<LCourse>();
        foreach (var course in allCourses)
        {
            if (mappedIds.Contains(course.SeriesId)) courses.Add(course);
            else issues.Add(new("AccessCourse", course.Id, DataIssueRules.MissingReference,
                "Kurz nelze načíst. V Accessu chybí odpovídající série nebo ji nelze načíst."));
        }

        return new(new(physicians, physicists, sites, techniques, machines, patients, series, courses),
            seriesIds, allCourses.Select(c => c.Id).ToHashSet(), issues);

        Task<List<T>> Export<T>(string table, Func<Dictionary<string, string>, T> map) =>
            ExportTableAsync(path, table, map, ct);
    }

    private static LPerson Person(Dictionary<string, string> r, string id) =>
        new(RequiredInt(r, id), r["Prijmeni"].Trim(), r["Jmeno"].Trim(), CreatedAt(r), null, Bool(r, "Aktivni"));

    private static LLookup Lookup(Dictionary<string, string> r, string id) =>
        new(RequiredInt(r, id), r["Nazev"].Trim(), Null(r["Poznamka"]), CreatedAt(r), null, Bool(r, "Aktivni"));

    private static string? Null(string value) => string.IsNullOrWhiteSpace(value) ? null : value;
    private static int? Int(Dictionary<string, string> r, string column) =>
        Null(r[column]) is { } value ? int.Parse(value, CultureInfo.InvariantCulture) : null;
    private static int RequiredInt(Dictionary<string, string> r, string column) =>
        Int(r, column) ?? throw new InvalidDataException();
    private static bool Bool(Dictionary<string, string> r, string column) => r[column] switch
    {
        "1" or "-1" => true,
        "0" or "" => false,
        _ => throw new InvalidDataException(),
    };
    private static DateTime? Date(Dictionary<string, string> r, string column) =>
        Null(r[column]) is { } value ? DateTime.ParseExact(value, "yyyy-MM-dd HH:mm:ss", CultureInfo.InvariantCulture) : null;
    private static DateOnly? Day(Dictionary<string, string> r, string column) =>
        Date(r, column) is { } value ? DateOnly.FromDateTime(value) : null;
    private static DateTime CreatedAt(Dictionary<string, string> r) => Date(r, "Vytvoreno") ?? DateTime.UnixEpoch;

    private static async Task<List<T>> ExportTableAsync<T>(string path, string table,
        Func<Dictionary<string, string>, T> map, CancellationToken ct)
    {
        var start = new ProcessStartInfo("mdb-export")
        {
            RedirectStandardOutput = true,
            RedirectStandardError = true,
            UseShellExecute = false,
        };
        foreach (var arg in new[] { "-D", "%Y-%m-%d %H:%M:%S", "-T", "%Y-%m-%d %H:%M:%S", path, table })
            start.ArgumentList.Add(arg);
        using var process = Process.Start(start) ?? throw new InvalidOperationException();
        try
        {
            var output = process.StandardOutput.ReadToEndAsync(ct);
            var error = process.StandardError.ReadToEndAsync(ct);
            await process.WaitForExitAsync(ct);
            await Task.WhenAll(output, error);
            if (process.ExitCode != 0 || !string.IsNullOrWhiteSpace(error.Result))
                throw new InvalidDataException($"Access export failed for table {table}.");

            using var csv = new TextFieldParser(new StringReader(output.Result));
            csv.SetDelimiters(",");
            csv.TrimWhiteSpace = false;
            var headers = csv.ReadFields() ?? throw new InvalidDataException($"Missing header in table {table}.");
            var result = new List<T>();
            while (csv.ReadFields() is { } values)
            {
                ct.ThrowIfCancellationRequested();
                if (values.Length != headers.Length) throw new InvalidDataException($"Malformed row in table {table}.");
                result.Add(map(headers.Zip(values).ToDictionary(x => x.First, x => x.Second, StringComparer.OrdinalIgnoreCase)));
            }
            return result;
        }
        finally
        {
            if (!process.HasExited) process.Kill();
        }
    }
}
