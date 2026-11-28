using System.Text;

namespace RtCareFlow.App.Intake;

/// <summary>One data line of an intake CSV file: its 1-based line number and its columns.</summary>
public sealed record IntakeCsvLine(int LineNumber, string[] Columns);

/// <summary>
/// A read intake CSV file: a file-level error (header, encoding, empty) or its data lines, split by the separator the
/// header uses (<see cref="Separator"/>).
/// </summary>
public sealed record IntakeCsvFile(string? Error, IReadOnlyList<IntakeCsvLine> Lines, char Separator = IntakeCsv.Comma)
{
    public static IntakeCsvFile Failed(string error) => new(error, []);

    /// <summary>"čárkou" / "středníkem", for row errors ("5 sloupců oddělených …").</summary>
    public string SeparatorInstrumental => Separator == IntakeCsv.Semicolon ? "středníkem" : "čárkou";
}

/// <summary>
/// The intake CSV format (CONTRACTS.md § Intake), shared by the folder watcher and the manual upload so the two can't
/// drift: header <see cref="ExpectedHeader"/>, separated by commas or semicolons (detected from the header line; the
/// pack's sample files and Czech Excel use ';'), UTF-8 with or without BOM.
/// </summary>
public static class IntakeCsv
{
    public const char Comma = ',';
    public const char Semicolon = ';';
    public const string ExpectedHeader = "PatientId,LastName,FirstName,CourseId,CtSimDate";
    public static readonly IReadOnlyList<string> Columns = ExpectedHeader.Split(Comma);
    private const string HeaderHint = $"Očekávaná hlavička: {ExpectedHeader} (oddělovač čárka nebo středník)";
    /// <summary>Largest file a user may upload (10 MB, roughly 200 000 rows; raised from 1 MB on 28. 11.).</summary>
    public const int MaxUploadBytes = 10 * 1024 * 1024;

    /// <summary><see cref="MaxUploadBytes"/> as the user reads it in messages.</summary>
    public const string MaxUploadLabel = "10 MB";

    private static readonly UTF8Encoding StrictUtf8 = new(encoderShouldEmitUTF8Identifier: false, throwOnInvalidBytes: true);

    /// <summary>Reads and parses a file. Non-UTF-8 bytes are a file-level error, never garbled names.</summary>
    public static async Task<IntakeCsvFile> ReadAsync(Stream stream, CancellationToken ct = default)
    {
        string text;
        try
        {
            using var reader = new StreamReader(stream, StrictUtf8, detectEncodingFromByteOrderMarks: false);
            text = await reader.ReadToEndAsync(ct);
        }
        catch (DecoderFallbackException)
        {
            return IntakeCsvFile.Failed("Soubor není v kódování UTF-8. V Excelu ho uložte jako „CSV UTF-8 (s oddělovači)“.");
        }
        return Parse(text);
    }

    public static IntakeCsvFile Parse(string text)
    {
        var lines = text.Split('\n').Select(l => l.TrimStart('﻿').TrimEnd('\r')).ToList();
        if (lines.All(string.IsNullOrWhiteSpace)) return IntakeCsvFile.Failed("Soubor je prázdný.");

        var header = lines[0].Trim();
        var separator = DetectSeparator(header);
        var headerColumns = header.Split(separator).Select(c => c.Trim()).ToList();
        if (!headerColumns.SequenceEqual(Columns, StringComparer.OrdinalIgnoreCase))
        {
            var present = headerColumns.ToHashSet(StringComparer.OrdinalIgnoreCase);
            if (present.Contains("AppointmentDateTime") && present.Contains("MachineId"))
                return IntakeCsvFile.Failed("Tohle je export termínů z ARIA (PatientActivity), ne dávka z CT simulátoru. Nahrajte ho na záložce ARIA.");
            var missing = Columns.Where(c => !present.Contains(c)).ToList();
            return IntakeCsvFile.Failed(missing.Count > 0
                ? $"V hlavičce chybí {(missing.Count == 1 ? "sloupec" : "sloupce")} {string.Join(", ", missing)}. {HeaderHint}"
                : $"Neplatná hlavička. {HeaderHint}");
        }

        var data = new List<IntakeCsvLine>();
        for (var i = 1; i < lines.Count; i++)
        {
            if (string.IsNullOrWhiteSpace(lines[i])) continue;
            data.Add(new IntakeCsvLine(i + 1, lines[i].Split(separator)));
        }
        return data.Count == 0 ? IntakeCsvFile.Failed("Soubor neobsahuje žádné řádky.") : new IntakeCsvFile(null, data, separator);
    }

    /// <summary>';' when the header has more semicolons than commas (Czech Excel, the pack's files), else ','.</summary>
    public static char DetectSeparator(string header) =>
        header.Count(c => c == Semicolon) > header.Count(c => c == Comma) ? Semicolon : Comma;
}
