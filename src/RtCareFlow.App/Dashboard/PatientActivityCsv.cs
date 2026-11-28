using System.Globalization;
using System.Text;

namespace RtCareFlow.App.Dashboard;

/// <summary>A parsed ARIA appointment export. <see cref="Error"/> set = the file is refused whole.</summary>
/// <param name="Skipped">Data lines left out because the appointment time or the machine is missing or unreadable.</param>
public sealed record PatientActivityCsvFile(string? Error, List<PatientActivity> Rows, int Skipped)
{
    public static PatientActivityCsvFile Failed(string error) => new(error, [], 0);
}

/// <summary>
/// The ARIA appointment export (PatientActivity.csv), read by the LU dashboard and checked on upload (Import → ARIA).
/// Columns are found by name, so their order and extra columns don't matter. ARIA reports name a repeated column with a
/// "1" suffix ("ActivityNameENU1", "AppointmentStatus1"), so a column is also found under that name. Separator ',' or
/// ';' (from the header), dates as ARIA writes them (M/d/yyyy h:mm:ss AM) or as Czech Excel does (d.M.yyyy H:mm).
/// </summary>
public static class PatientActivityCsv
{
    /// <summary>Largest upload: 50 MB (half a year of the pack's export is about 2.5 MB).</summary>
    public const int MaxUploadBytes = 50 * 1024 * 1024;
    public const string MaxUploadLabel = "50 MB";

    public const string Appointment = "AppointmentDateTime";
    public const string Start = "ActivityStartDateTime";
    public const string End = "ActivityEndDateTime";
    public const string Activity = "ActivityNameENU";
    public const string Patient = "DimPatientID";
    public const string Status = "AppointmentStatus";
    public const string Machine = "MachineId";

    /// <summary>Columns the dashboard can't work without; start and end times are optional (future appointments have none).</summary>
    public static readonly IReadOnlyList<string> Required = [Appointment, Activity, Patient, Status, Machine];

    private static readonly string[] DateFormats =
    [
        "M/d/yyyy h:mm:ss tt", "M/d/yyyy H:mm:ss", "M/d/yyyy h:mm tt", "M/d/yyyy H:mm",
        "d.M.yyyy H:mm:ss", "d.M.yyyy H:mm", "yyyy-MM-dd HH:mm:ss", "yyyy-MM-ddTHH:mm:ss", "yyyy-MM-dd HH:mm",
    ];

    private static readonly UTF8Encoding StrictUtf8 = new(encoderShouldEmitUTF8Identifier: false, throwOnInvalidBytes: true);

    /// <summary>Reads an uploaded file. Non-UTF-8 bytes are a file-level error, never garbled names.</summary>
    public static async Task<PatientActivityCsvFile> ReadAsync(Stream stream, CancellationToken ct = default)
    {
        string text;
        try
        {
            using var reader = new StreamReader(stream, StrictUtf8, detectEncodingFromByteOrderMarks: false, leaveOpen: true);
            text = await reader.ReadToEndAsync(ct);
        }
        catch (DecoderFallbackException)
        {
            return PatientActivityCsvFile.Failed("Soubor není v kódování UTF-8. V Excelu ho uložte jako „CSV UTF-8 (s oddělovači)“.");
        }
        return Parse(text.Split('\n'));
    }

    public static PatientActivityCsvFile Parse(IEnumerable<string> lines)
    {
        string[]? header = null;
        var separator = ',';
        int[] at = [];
        var rows = new List<PatientActivity>();
        var skipped = 0;
        foreach (var raw in lines)
        {
            var line = raw.TrimStart('﻿').TrimEnd('\r');
            if (string.IsNullOrWhiteSpace(line)) continue;
            if (header is null)
            {
                separator = line.Count(c => c == ';') > line.Count(c => c == ',') ? ';' : ',';
                header = Split(line, separator).Select(c => c.Trim()).ToArray();
                if (HeaderError(header) is { } error) return PatientActivityCsvFile.Failed(error);
                at = [.. new[] { Appointment, Start, End, Activity, Patient, Status, Machine }.Select(c => IndexOf(header, c))];
                continue;
            }
            var cols = Split(line, separator);
            string Col(int i) => i >= 0 && i < cols.Count ? cols[i].Trim() : "";
            var machine = Col(at[6]);
            if (!TryDate(Col(at[0]), out var appointment) || machine.Length == 0)
            {
                skipped++;
                continue;
            }
            rows.Add(new PatientActivity(appointment,
                TryDate(Col(at[1]), out var s) ? s : null,
                TryDate(Col(at[2]), out var e) ? e : null,
                Col(at[3]), Col(at[4]), Col(at[5]), MachineDashboardCalculator.SuffixName(machine), machine));
        }
        if (header is null) return PatientActivityCsvFile.Failed("Soubor je prázdný.");
        if (rows.Count == 0)
            return PatientActivityCsvFile.Failed(skipped == 0
                ? "Soubor neobsahuje žádné řádky."
                : $"Žádný řádek nemá čitelné datum termínu ({Appointment}) a přístroj ({Machine}). Datum čekáme jako 8/3/2026 7:00:00 AM nebo 3.8.2026 7:00.");
        return new PatientActivityCsvFile(null, rows, skipped);
    }

    /// <summary>The column's index, or of its "1"-suffixed twin from an ARIA report; -1 when neither is there.</summary>
    public static int IndexOf(string[] header, string column)
    {
        var i = Array.FindIndex(header, h => h.Equals(column, StringComparison.OrdinalIgnoreCase));
        return i >= 0 ? i : Array.FindIndex(header, h => h.Equals(column + "1", StringComparison.OrdinalIgnoreCase));
    }

    private static string? HeaderError(string[] header)
    {
        var missing = Required.Where(c => IndexOf(header, c) < 0).ToList();
        if (missing.Count == 0) return null;
        var names = header.ToHashSet(StringComparer.OrdinalIgnoreCase);
        if (names.Contains("PatientId") && names.Contains("CtSimDate"))
            return "Tohle je dávka pacientů z CT simulátoru, ne export termínů z ARIA. Nahrajte ji na záložce CT simulace.";
        return $"V hlavičce chybí {(missing.Count == 1 ? "sloupec" : "sloupce")} {string.Join(", ", missing)}. " +
               $"Čekáme export termínů z ARIA (PatientActivity) se sloupci {string.Join(", ", Required)}, volitelně {Start} a {End}.";
    }

    /// <summary>Splits one line; a value in double quotes may hold the separator ("" is a literal quote).</summary>
    private static List<string> Split(string line, char separator)
    {
        if (!line.Contains('"')) return [.. line.Split(separator)];
        var result = new List<string>();
        var current = new StringBuilder();
        var quoted = false;
        for (var i = 0; i < line.Length; i++)
        {
            var c = line[i];
            if (c == '"')
            {
                if (quoted && i + 1 < line.Length && line[i + 1] == '"') { current.Append('"'); i++; }
                else quoted = !quoted;
            }
            else if (c == separator && !quoted) { result.Add(current.ToString()); current.Clear(); }
            else current.Append(c);
        }
        result.Add(current.ToString());
        return result;
    }

    private static bool TryDate(string s, out DateTime d) =>
        DateTime.TryParseExact(s, DateFormats, CultureInfo.InvariantCulture, DateTimeStyles.None, out d);
}
