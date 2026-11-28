using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;

namespace RtCareFlow.App.Intake;

/// <summary>One incoming CT simulation, after parsing but before validation (strings as received).</summary>
public sealed record IntakeRow(string? PatientId, string? LastName, string? FirstName, string? CourseId, string? CtSimDate);

/// <summary>A validated row.</summary>
public sealed record ValidIntakeRow(string BirthNumber, string LastName, string FirstName, string CourseCode,
    int SeriesNumber, int CourseNumber, DateOnly CtSimulationDate);

/// <summary>Pure intake rules: validation, course code parsing, idempotency key (CONTRACTS.md § Intake).</summary>
public static partial class IntakeRules
{
    [GeneratedRegex(@"^\d{9,10}$")]
    private static partial Regex BirthNumberRegex();

    [GeneratedRegex(@"^C(\d{1,4})\.(\d{1,4})$", RegexOptions.IgnoreCase)]
    private static partial Regex CourseCodeRegex();

    public static bool TryParseCourseCode(string? code, out int series, out int course)
    {
        series = course = 0;
        var m = code is null ? null : CourseCodeRegex().Match(code.Trim());
        if (m is not { Success: true }) return false;
        series = int.Parse(m.Groups[1].Value, CultureInfo.InvariantCulture);
        course = int.Parse(m.Groups[2].Value, CultureInfo.InvariantCulture);
        return series >= 1 && course >= 1;
    }

    /// <summary>Accepts yyyy-MM-dd (API) and dd.MM.yyyy (CSV).</summary>
    public static bool TryParseDate(string? value, out DateOnly date) =>
        DateOnly.TryParseExact(value?.Trim(), ["yyyy-MM-dd", "dd.MM.yyyy", "d.M.yyyy"], CultureInfo.InvariantCulture,
            DateTimeStyles.None, out date);

    /// <summary>Validates a row. Field names in the error dictionary are the API's camelCase names.</summary>
    public static ValidIntakeRow? Validate(IntakeRow row, out Dictionary<string, string[]> errors)
    {
        errors = [];
        var birthNumber = (row.PatientId ?? "").Trim().Replace("/", "");
        if (birthNumber.Length == 0) errors["patientId"] = ["Rodné číslo je povinné."];
        else if (!BirthNumberRegex().IsMatch(birthNumber)) errors["patientId"] = ["Rodné číslo musí mít 9–10 číslic."];

        var last = (row.LastName ?? "").Trim();
        if (last.Length == 0) errors["lastName"] = ["Příjmení je povinné."];
        else if (last.Length > 100) errors["lastName"] = ["Příjmení může mít nejvýše 100 znaků."];

        var first = (row.FirstName ?? "").Trim();
        if (first.Length == 0) errors["firstName"] = ["Jméno je povinné."];
        else if (first.Length > 100) errors["firstName"] = ["Jméno může mít nejvýše 100 znaků."];

        var code = (row.CourseId ?? "").Trim().ToUpperInvariant();
        int series = 0, course = 0;
        if (code.Length == 0) errors["courseId"] = ["Kód kurzu je povinný."];
        else if (!TryParseCourseCode(code, out series, out course))
            errors["courseId"] = ["Kód kurzu musí mít tvar C{série}.{kurz}, např. C2.1."];

        DateOnly ct = default;
        if (string.IsNullOrWhiteSpace(row.CtSimDate)) errors["ctSimDate"] = ["Datum CT simulace je povinné."];
        else if (!TryParseDate(row.CtSimDate, out ct)) errors["ctSimDate"] = ["Datum CT simulace musí být ve formátu yyyy-MM-dd nebo dd.MM.yyyy."];

        return errors.Count > 0 ? null : new ValidIntakeRow(birthNumber, last, first, code, series, course, ct);
    }

    /// <summary>SHA-256 (hex) of the normalised (birth number, course code, CT date).</summary>
    public static string IdempotencyKey(string birthNumber, string courseCode, DateOnly ctDate)
    {
        var raw = $"{birthNumber.Trim()}|{courseCode.Trim().ToUpperInvariant()}|{ctDate:yyyy-MM-dd}";
        return Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(raw)));
    }
}
