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
        app.MapGet("/api/dashboard/machines", (DateOnly? date, MachineDashboardService svc) => Results.Ok(svc.Get(date)))
            .WithTags("Dashboard").RequirePermission(Permissions.DashboardRead)
            .Produces<MachineDashboardDto>().WithStandardErrors();
        return app;
    }
}

/// <param name="Date">Centre day; Days = Date ± 2.</param>
public record MachineDashboardDto(
    DateOnly Date,
    IReadOnlyList<DateOnly> Days,
    IReadOnlyList<string> Machines,
    IReadOnlyList<DashboardMetricDto> Metrics,
    IReadOnlyList<MachineDayCellDto> Cells);

/// <summary>A switchable indicator ("ukazatel"). Code = the camelCase JSON property name in MachineDayCellDto (e.g. "treatedPatients").</summary>
public record DashboardMetricDto(string Code, string DisplayName, string Unit);

public record MachineDayCellDto(
    string Machine,
    DateOnly Day,
    int TreatedPatients,
    double OperatingHours,
    int Interrupted,
    int Stereotactic,
    int Paediatric,
    int NewSetups);
