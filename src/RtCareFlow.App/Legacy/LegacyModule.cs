namespace RtCareFlow.App.Legacy;

/// <summary>Lane A: loads the pack's T-SQL fill scripts into the `legacy` schema and transforms them.</summary>
public interface ILegacyImporter
{
    /// <summary>Runs the import when no migrated data exists yet. Idempotent.</summary>
    Task ImportIfEmptyAsync(CancellationToken ct = default);
}

public static class LegacyModule
{
    public static IServiceCollection AddLegacy(this IServiceCollection services)
    {
        services.AddScoped<LegacyImporter>();
        services.AddScoped<ILegacyImporter>(sp => sp.GetRequiredService<LegacyImporter>());
        services.AddScoped<IDataIssueService, DataIssueService>();
        return services;
    }

    public static IEndpointRouteBuilder MapLegacyEndpoints(this IEndpointRouteBuilder app)
    {
        LegacyEndpoints.Map(app);
        return app;
    }
}

/// <summary>Data issue rule codes (contract: docs/CONTRACTS.md § Data issues).</summary>
public static class DataIssueRules
{
    public const string DuplicateCourseNumber = "DuplicateCourseNumber";
    public const string CourseSeriesMismatch = "CourseSeriesMismatch";
    public const string DuplicateSeriesNumber = "DuplicateSeriesNumber";
    public const string UnparsableCode = "UnparsableCode";
    public const string InvalidAccessPatient = "InvalidAccessPatient";
    public const string MissingReference = "MissingReference";
}

/// <summary>Czech labels of the data issue rules (UI + migration report).</summary>
public static class DataIssueRuleInfo
{
    public static readonly IReadOnlyList<(string Rule, string DisplayName)> All =
    [
        (DataIssueRules.DuplicateCourseNumber, "Duplicitní číslo kurzu v sérii"),
        (DataIssueRules.CourseSeriesMismatch, "Kód kurzu neodpovídá sérii"),
        (DataIssueRules.DuplicateSeriesNumber, "Duplicitní číslo série u pacienta"),
        (DataIssueRules.UnparsableCode, "Nečitelný kód série nebo kurzu"),
        (DataIssueRules.MissingReference, "Odkaz na neexistující záznam"),
        (DataIssueRules.InvalidAccessPatient, "Neplatné údaje o pacientovi v Accessu"),
    ];

    public static string DisplayName(string rule) => All.FirstOrDefault(r => r.Rule == rule).DisplayName ?? rule;
}

/// <summary>Allowed-but-notable legacy patterns: reported in the migration report, not data issues.</summary>
public static class Observations
{
    public const string SeriesStartingAboveOne = "SeriesStartingAboveOne";
    public const string SeriesWithoutCourse = "SeriesWithoutCourse";
    public const string StartDateWithoutContouringDate = "StartDateWithoutContouringDate";

    public static string DisplayName(string code) => code switch
    {
        SeriesStartingAboveOne => "Série číslovaná od C2 výš bez C1 u pacienta",
        SeriesWithoutCourse => "Série zatím bez kurzu",
        StartDateWithoutContouringDate => "Datum zahájení bez data zakreslení",
        _ => code,
    };
}
