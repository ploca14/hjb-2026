using RtCareFlow.App.Auth;
using RtCareFlow.App.Features.Shared;

namespace RtCareFlow.App.Dashboard;

/// <summary>Lane D: LU1–LU5 operations dashboard from PatientActivity.csv.</summary>
public static class DashboardModule
{
    public static IServiceCollection AddDashboard(this IServiceCollection services, IConfiguration config)
    {
        services.Configure<DashboardOptions>(config.GetSection("Dashboard"));
        services.PostConfigure<DashboardOptions>(o =>
        {
            o.PatientActivityPath = Integrations.LanePaths.Resolve(o.PatientActivityPath);
            if (o.ActivityLookupPath is not null) o.ActivityLookupPath = Integrations.LanePaths.Resolve(o.ActivityLookupPath);
        });
        services.AddSingleton<MachineDashboardService>();
        return services;
    }

    public static IEndpointRouteBuilder MapDashboardEndpoints(this IEndpointRouteBuilder app)
    {
        app.MapGet("/api/dashboard/machines", async (DateOnly? date, MachineDashboardService svc, CancellationToken ct) =>
                Results.Ok(await svc.GetAsync(date, ct)))
            .WithTags("Dashboard").RequirePermission(Permissions.DashboardRead)
            .Produces<MachineDashboardDto>().WithStandardErrors();
        return app;
    }
}

/// <param name="Date">Centre day; Days = Date ± 2.</param>
/// <param name="Machines">Machine names (the columns): the active machines with an ARIA id plus any machine in the data.</param>
public record MachineDashboardDto(
    DateOnly Date,
    IReadOnlyList<DateOnly> Days,
    IReadOnlyList<string> Machines,
    IReadOnlyList<DashboardMetricDto> Metrics,
    IReadOnlyList<MachineDayCellDto> Cells);

/// <summary>A switchable indicator ("ukazatel"). Code = the camelCase JSON property name in MachineDayCellDto (e.g. "treatedPatients").</summary>
public record DashboardMetricDto(string Code, string DisplayName, string Unit);

/// <param name="CompletedPatients">Treated patients whose treatment is already done (Completed / Pt. CompltFinish).</param>
/// <param name="RemainingPatients">Treated patients still to go that day (Open / In Progress): TreatedPatients − CompletedPatients.</param>
/// <param name="FirstStart">Start of the machine's day (first treatment start), null when the machine didn't run.</param>
/// <param name="LastEnd">End of the machine's day (last treatment end), null when the machine didn't run.</param>
/// <param name="Machine">Machine name, one of MachineDashboardDto.Machines (ARIA MachineId resolved via Machine.ExternalId).</param>
public record MachineDayCellDto(
    string Machine,
    DateOnly Day,
    int TreatedPatients,
    double OperatingHours,
    int Interrupted,
    int Stereotactic,
    int Paediatric,
    int NewSetups,
    int CompletedPatients,
    int RemainingPatients,
    TimeOnly? FirstStart,
    TimeOnly? LastEnd);
