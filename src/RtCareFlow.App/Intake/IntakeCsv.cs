using System.Text;

namespace RtCareFlow.App.Intake;

/// <summary>One data line of an intake CSV file: its 1-based line number and its columns.</summary>
public sealed record IntakeCsvLine(int LineNumber, string[] Columns);

/// <summary>A read intake CSV file: a file-level error (header, encoding, empty) or its data lines.</summary>
public sealed record IntakeCsvFile(string? Error, IReadOnlyList<IntakeCsvLine> Lines)
{
    public static IntakeCsvFile Failed(string error) => new(error, []);
}

/// <summary>
/// The intake CSV format (CONTRACTS.md § Intake), shared by the folder watcher and the manual upload so the two can't
/// drift: header <see cref="ExpectedHeader"/>, comma-separated only, UTF-8 with or without BOM.
/// </summary>
public static class IntakeCsv
{
    /// <summary>Comma-separated only; a file using ';' fails on the header.</summary>
    public const char Separator = ',';
    public const string ExpectedHeader = "PatientId,LastName,FirstName,CourseId,CtSimDate";
    public static readonly IReadOnlyList<string> Columns = ExpectedHeader.Split(Separator);
    /// <summary>Largest file a user may upload (1 MB, roughly 20 000 rows).</summary>
    public const int MaxUploadBytes = 1024 * 1024;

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
        if (header.Contains(';'))
            return IntakeCsvFile.Failed($"Soubor je oddělený středníky; použijte čárky. Očekávaná hlavička: {ExpectedHeader}");
        if (!string.Equals(header, ExpectedHeader, StringComparison.OrdinalIgnoreCase))
        {
            var present = header.Split(Separator).Select(c => c.Trim()).ToHashSet(StringComparer.OrdinalIgnoreCase);
            var missing = Columns.Where(c => !present.Contains(c)).ToList();
            return IntakeCsvFile.Failed(missing.Count > 0
                ? $"V hlavičce chybí {(missing.Count == 1 ? "sloupec" : "sloupce")} {string.Join(", ", missing)}. Očekávaná hlavička: {ExpectedHeader}"
                : $"Neplatná hlavička, očekáváno: {ExpectedHeader}");
        }

        var data = new List<IntakeCsvLine>();
        for (var i = 1; i < lines.Count; i++)
        {
            if (string.IsNullOrWhiteSpace(lines[i])) continue;
            data.Add(new IntakeCsvLine(i + 1, lines[i].Split(Separator)));
        }
        return data.Count == 0 ? IntakeCsvFile.Failed("Soubor neobsahuje žádné řádky.") : new IntakeCsvFile(null, data);
    }
}
