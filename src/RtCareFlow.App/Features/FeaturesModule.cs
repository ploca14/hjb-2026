using RtCareFlow.App.Auth;
using RtCareFlow.App.Domain;
using RtCareFlow.App.Features.Lookups;
using RtCareFlow.App.Features.Patients;
using RtCareFlow.App.Features.SeriesFeature;
using RtCareFlow.App.Features.Shared;
using RtCareFlow.App.Features.Steps;

namespace RtCareFlow.App.Features;

/// <summary>Lane B: the REST API for patients, series, courses, steps, lookups, statistics.</summary>
public static class FeaturesModule
{
    public static IServiceCollection AddFeatures(this IServiceCollection services)
    {
        services.AddProblemDetails();
        return services;
    }

    public static IEndpointRouteBuilder MapFeatureEndpoints(this IEndpointRouteBuilder app)
    {
        var api = app.MapGroup("/api");

        api.MapGet("/lookups", () => Stub.NotImplemented("B"))
            .WithTags("Lookups").RequirePermission(Permissions.SeriesRead)
            .Produces<LookupsDto>().WithStandardErrors();

        var patients = api.MapGroup("/patients").WithTags("Patients");
        patients.MapGet("/", (string? search) => Stub.NotImplemented("B"))
            .RequirePermission(Permissions.SeriesRead).Produces<List<PatientDto>>().WithStandardErrors();
        patients.MapGet("/{id:int}", (int id) => Stub.NotImplemented("B"))
            .RequirePermission(Permissions.SeriesRead).Produces<PatientDetailDto>().WithStandardErrors();
        patients.MapPost("/", (CreatePatientRequest req) => Stub.NotImplemented("B"))
            .RequirePermission(Permissions.SeriesEdit).Produces<PatientDto>(201).ProducesProblem(409).WithStandardErrors();
        patients.MapPut("/{id:int}", (int id, UpdatePatientRequest req) => Stub.NotImplemented("B"))
            .RequirePermission(Permissions.SeriesEdit).Produces<PatientDto>().WithStandardErrors();
        patients.MapPost("/{id:int}/series", (int id, CreateSeriesRequest req) => Stub.NotImplemented("B"))
            .RequirePermission(Permissions.SeriesEdit).Produces<SeriesDetailDto>(201).ProducesProblem(409).WithStandardErrors();

        var series = api.MapGroup("/series").WithTags("Series");
        series.MapGet("/", (SeriesFilter? filter, int? machineId, string? search, SeriesSort? sort, int? page, int? pageSize) => Stub.NotImplemented("B"))
            .RequirePermission(Permissions.SeriesRead).Produces<SeriesListResponse>().WithStandardErrors();
        series.MapGet("/export.csv", (SeriesFilter? filter, int? machineId, string? search, SeriesSort? sort) => Stub.NotImplemented("B"))
            .RequirePermission(Permissions.SeriesRead).Produces<string>(200, "text/csv").WithStandardErrors();
        series.MapGet("/{id:int}", (int id) => Stub.NotImplemented("B"))
            .RequirePermission(Permissions.SeriesRead).Produces<SeriesDetailDto>().WithStandardErrors();
        series.MapPut("/{id:int}", (int id, UpdateSeriesRequest req) => Stub.NotImplemented("B"))
            .RequirePermission(Permissions.SeriesEdit).Produces<SeriesDetailDto>().WithStandardErrors();
        series.MapPost("/{id:int}/archive", (int id, ArchiveSeriesRequest req) => Stub.NotImplemented("B"))
            .RequirePermission(Permissions.ArchiveManage).Produces<SeriesDetailDto>().WithStandardErrors();
        series.MapGet("/{id:int}/history", (int id) => Stub.NotImplemented("B"))
            .RequirePermission(Permissions.SeriesRead).Produces<List<EventDto>>().WithStandardErrors();
        series.MapPost("/{id:int}/courses", (int id, CreateCourseRequest req) => Stub.NotImplemented("B"))
            .RequirePermission(Permissions.SeriesEdit).Produces<SeriesDetailDto>(201).ProducesProblem(409).WithStandardErrors();

        api.MapPut("/courses/{id:int}", (int id, UpdateCourseRequest req) => Stub.NotImplemented("B"))
            .WithTags("Series").RequirePermission(Permissions.SeriesEdit).Produces<SeriesDetailDto>().WithStandardErrors();

        var steps = api.MapGroup("/steps").WithTags("Steps");
        steps.MapPost("/{id:int}/assign", (int id, AssignStepRequest req) => Stub.NotImplemented("B"))
            .RequirePermission(Permissions.SeriesAssign).Produces<SeriesDetailDto>().ProducesProblem(409).WithStandardErrors();
        steps.MapPost("/{id:int}/complete", (int id, CompleteStepRequest req) => Stub.NotImplemented("B"))
            .RequirePermission(Permissions.StepComplete).Produces<SeriesDetailDto>().ProducesProblem(409).WithStandardErrors();

        api.MapGet("/statistics", (StatisticsGroupBy groupBy) => Stub.NotImplemented("B"))
            .WithTags("Statistics").RequirePermission(Permissions.SeriesRead).Produces<List<StatisticsRowDto>>().WithStandardErrors();

        return app;
    }
}
