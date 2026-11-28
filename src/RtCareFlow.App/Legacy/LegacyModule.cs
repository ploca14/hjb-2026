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
        services.AddScoped<ILegacyImporter, NoOpLegacyImporter>();
        return services;
    }

    public static IEndpointRouteBuilder MapLegacyEndpoints(this IEndpointRouteBuilder app)
    {
        LegacyEndpoints.Map(app);
        return app;
    }
}

/// <summary>Placeholder until lane A implements the real importer.</summary>
internal sealed class NoOpLegacyImporter(ILogger<NoOpLegacyImporter> log) : ILegacyImporter
{
    public Task ImportIfEmptyAsync(CancellationToken ct = default)
    {
        log.LogWarning("Legacy import not implemented yet (lane A)");
        return Task.CompletedTask;
    }
}

/// <summary>Data issue rule codes (contract: docs/CONTRACTS.md § Data issues).</summary>
public static class DataIssueRules
{
    public const string DuplicateCourseNumber = "DuplicateCourseNumber";
    public const string CourseSeriesMismatch = "CourseSeriesMismatch";
    public const string DuplicateSeriesNumber = "DuplicateSeriesNumber";
    public const string UnparsableCode = "UnparsableCode";
    public const string MissingReference = "MissingReference";
}
