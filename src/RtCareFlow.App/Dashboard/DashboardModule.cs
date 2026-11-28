using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Options;
using Microsoft.Net.Http.Headers;
using Microsoft.OpenApi;
using RtCareFlow.App.Auth;
using RtCareFlow.App.Features.SeriesFeature;
using RtCareFlow.App.Features.Shared;

namespace RtCareFlow.App.Dashboard;

/// <summary>Lane D: LU1–LU5 operations dashboard from PatientActivity.csv.</summary>
public static class DashboardModule
{
    private const string ApiKeyHeader = "X-Api-Key";
    private const string CsvMediaType = "text/csv";

    public static IServiceCollection AddDashboard(this IServiceCollection services, IConfiguration config)
    {
        services.Configure<DashboardOptions>(config.GetSection("Dashboard"));
        services.PostConfigure<DashboardOptions>(o =>
        {
            o.PatientActivityPath = Integrations.LanePaths.Resolve(o.PatientActivityPath);
            o.IncomingActivityPath = Integrations.LanePaths.Resolve(o.IncomingActivityPath);
            if (o.ActivityLookupPath is not null) o.ActivityLookupPath = Integrations.LanePaths.Resolve(o.ActivityLookupPath);
            o.UploadFolder = Integrations.LanePaths.Resolve(o.UploadFolder);
        });
        services.AddSingleton<MachineDashboardService>();
        services.AddScoped<PatientActivityImporter>();
        services.AddScoped<MachineForecastService>();
        return services;
    }

    public static IEndpointRouteBuilder MapDashboardEndpoints(this IEndpointRouteBuilder app)
    {
        app.MapGet("/api/dashboard/machines", async (DateOnly? date, MachineDashboardService svc, CancellationToken ct) =>
                Results.Ok(await svc.GetAsync(date, ct)))
            .WithTags("Dashboard").RequirePermission(Permissions.DashboardRead)
            .Produces<MachineDashboardDto>().WithStandardErrors();

        // Import → ARIA: the appointment export the dashboard reads. Same permissions as Import z CT: intake.read to see
        // it, intake.confirm to replace the data (a write that read-only roles must not do).
        var activity = app.MapGroup("/api/dashboard/patient-activity").WithTags("Dashboard");
        activity.MapGet("/", async (PatientActivityImporter importer, CancellationToken ct) => Results.Ok(await importer.SourceAsync(ct)))
            .RequirePermission(Permissions.IntakeRead).Produces<PatientActivitySourceDto>().WithStandardErrors();
        // No antiforgery token: the auth cookie is SameSite=Lax, so a cross-site form post arrives without a session.
        activity.MapPost("/", UploadAsync)
            .RequirePermission(Permissions.IntakeConfirm)
            .DisableAntiforgery()
            .WithMetadata(new RequestSizeLimitAttribute(PatientActivityCsv.MaxUploadBytes + 64 * 1024))
            .Accepts<IFormFile>("multipart/form-data")
            .Produces<PatientActivityImportDto>()
            .WithStandardErrors();
        activity.MapDelete("/", async (PatientActivityImporter importer, CancellationToken ct) =>
                await importer.ResetAsync(ct) is { } reset
                    ? Results.Ok(reset)
                    : Results.Problem(statusCode: StatusCodes.Status409Conflict, title: "Provoz už počítá z dat ze zadání."))
            .RequirePermission(Permissions.IntakeConfirm)
            .Produces<PatientActivityImportDto>().WithStandardErrors().ProducesProblem(StatusCodes.Status409Conflict);
        app.MapPost("/api/v1/dashboard/patient-activities", async (HttpContext http, PatientActivityRequest row,
                IOptions<DashboardOptions> options, PatientActivityImporter importer, CancellationToken ct) =>
            {
                if (!MachineDashboardService.IsValidApiKey(http.Request.Headers[ApiKeyHeader], options.Value.ApiKeys))
                    return InvalidApiKey();
                var errors = new Dictionary<string, string[]>();
                if (row.AppointmentDateTime == default) errors["appointmentDateTime"] = ["A valid appointment date and time is required."];
                if (string.IsNullOrWhiteSpace(row.ActivityNameENU)) errors["activityNameENU"] = ["Activity name is required."];
                if (string.IsNullOrWhiteSpace(row.DimPatientID)) errors["dimPatientID"] = ["Patient identifier is required."];
                if (string.IsNullOrWhiteSpace(row.MachineId)) errors["machineId"] = ["Machine identifier is required."];
                if (errors.Count > 0) return Results.ValidationProblem(errors);
                await importer.ReceiveRowAsync(row, ct);
                return Results.Accepted(value: new PatientActivityAcceptedDto(true));
            })
            .WithTags("Dashboard").AllowAnonymous()
            .Accepts<PatientActivityRequest>("application/json")
            .Produces<PatientActivityAcceptedDto>(StatusCodes.Status202Accepted)
            .ProducesValidationProblem().ProducesProblem(StatusCodes.Status401Unauthorized);
        app.MapPost("/api/v1/dashboard/patient-activities/csv", UploadFromAriaAsync)
            .WithTags("Dashboard").AllowAnonymous()
            .WithSummary("Replace the dashboard's ARIA appointment export using X-Api-Key.")
            .WithMetadata(new RequestSizeLimitAttribute(PatientActivityCsv.MaxUploadBytes))
            .AddOpenApiOperationTransformer((operation, _, _) =>
            {
                operation.Parameters =
                [
                    new OpenApiParameter { Name = ApiKeyHeader, In = ParameterLocation.Header, Required = true,
                        Schema = new OpenApiSchema { Type = JsonSchemaType.String } },
                ];
                operation.RequestBody = new OpenApiRequestBody
                {
                    Required = true,
                    Content = new Dictionary<string, OpenApiMediaType>
                    {
                        [CsvMediaType] = new() { Schema = new OpenApiSchema { Type = JsonSchemaType.String } },
                    },
                };
                return Task.CompletedTask;
            })
            .Produces<PatientActivityImportDto>(StatusCodes.Status202Accepted)
            .ProducesProblem(StatusCodes.Status400BadRequest)
            .ProducesProblem(StatusCodes.Status401Unauthorized)
            .ProducesProblem(StatusCodes.Status413PayloadTooLarge)
            .ProducesProblem(StatusCodes.Status415UnsupportedMediaType);
        app.MapGet("/api/dashboard/machines/forecast",
                (DateOnly? from, int? days, MachineForecastService svc, CancellationToken ct) => svc.GetForecastAsync(from, days, ct))
            .WithTags("Dashboard").RequirePermission(Permissions.DashboardRead)
            .WithSummary("Expected machine minutes, utilisation and new patients per machine and working day (export bookings + estimate).")
            .Produces<MachineForecastDto>().WithStandardErrors();
        app.MapGet("/api/dashboard/machines/suggestion",
                (DateOnly? startDate, DateOnly? ctSimulationDate, int? techniqueId, MachineForecastService svc, CancellationToken ct) =>
                    svc.SuggestAsync(startDate, ctSimulationDate, techniqueId, ct))
            .WithTags("Dashboard").RequirePermission(Permissions.DashboardRead)
            .WithSummary("Machines by group, ranked by expected load over a new course's days; the least loaded per group is recommended.")
            .Produces<MachineSuggestionDto>().WithStandardErrors();
        app.MapGet("/api/dashboard/machines/rebalance-preview",
                async (string group, DateOnly? from, int? days, MachineForecastService svc, CancellationToken ct) =>
                {
                    if (from > DateOnly.MaxValue.AddDays(-90))
                        return Results.Problem(statusCode: StatusCodes.Status400BadRequest, title: "Datum je mimo rozsah výhledu.");
                    return await svc.PreviewRebalanceAsync(group, from, days, ct) is { } preview
                        ? Results.Ok(preview) : Results.NotFound();
                })
            .WithTags("Dashboard").RequirePermission(Permissions.DashboardRead).RequirePermission(Permissions.SeriesRead)
            .WithSummary("Preview moves of upcoming unplanned courses within one machine group.")
            .Produces<MachineRebalanceDto>().Produces(StatusCodes.Status404NotFound).WithStandardErrors();
        app.MapPost("/api/dashboard/machines/rebalance-apply",
                async (ApplyMachineRebalanceRequest req, MachineForecastService svc, SeriesService series, CancellationToken ct) =>
                {
                    if (string.IsNullOrWhiteSpace(req.Group) || req.Revision?.Length != 64 || req.From > DateOnly.MaxValue.AddDays(-90))
                        return Results.Problem(statusCode: StatusCodes.Status400BadRequest, title: "Vyberte platný návrh vyrovnání.");
                    return Results.Ok(await svc.ApplyRebalanceAsync(req, series, ct));
                })
            .WithTags("Dashboard").RequirePermission(Permissions.DashboardRead).RequirePermission(Permissions.SeriesRead)
            .RequirePermission(Permissions.SeriesEdit)
            .WithSummary("Apply an reviewed machine-group rebalance in one transaction.")
            .Produces<ApplyMachineRebalanceDto>().ProducesProblem(StatusCodes.Status409Conflict).WithStandardErrors();
        return app;
    }

    private static IResult UploadProblem(string message) => Results.Problem(statusCode: StatusCodes.Status400BadRequest, title: message);

    private static IResult InvalidApiKey() => Results.Problem(statusCode: StatusCodes.Status401Unauthorized,
        title: "Unauthorized", detail: "Missing or invalid X-Api-Key.");

    private static IResult UploadTooLarge() => Results.Problem(statusCode: StatusCodes.Status413PayloadTooLarge,
        title: $"The CSV exceeds {PatientActivityCsv.MaxUploadLabel}.");

    private static async Task<IResult> UploadFromAriaAsync(HttpRequest request, IOptions<DashboardOptions> options,
        PatientActivityImporter importer, CancellationToken ct)
    {
        if (!MachineDashboardService.IsValidApiKey(request.Headers[ApiKeyHeader], options.Value.ApiKeys))
            return InvalidApiKey();
        if (!MediaTypeHeaderValue.TryParse(request.ContentType, out var contentType) ||
            !string.Equals(contentType.MediaType.Value, CsvMediaType, StringComparison.OrdinalIgnoreCase))
            return Results.Problem(statusCode: StatusCodes.Status415UnsupportedMediaType, title: "Use Content-Type: text/csv.");
        if (request.ContentLength > PatientActivityCsv.MaxUploadBytes) return UploadTooLarge();

        using var buffer = new MemoryStream();
        var chunk = new byte[64 * 1024];
        try
        {
            int read;
            while ((read = await request.Body.ReadAsync(chunk, ct)) > 0)
            {
                if (buffer.Length + read > PatientActivityCsv.MaxUploadBytes) return UploadTooLarge();
                buffer.Write(chunk, 0, read);
            }
        }
        catch (BadHttpRequestException e) when (e.StatusCode == StatusCodes.Status413PayloadTooLarge)
        {
            return UploadTooLarge();
        }

        buffer.Position = 0;
        var parsed = await PatientActivityCsv.ReadAsync(buffer, ct);
        if (parsed.Error is not null) return UploadProblem(parsed.Error);
        var bytes = buffer.GetBuffer().AsMemory(0, (int)buffer.Length);
        return Results.Accepted(value: await importer.UploadFromAriaAsync(parsed, bytes, ct));
    }

    private static async Task<IResult> UploadAsync(IFormFile? file, PatientActivityImporter importer, CancellationToken ct)
    {
        if (file is null) return UploadProblem("Vyberte soubor CSV.");
        var fileName = Path.GetFileName(file.FileName).Trim();
        if (!fileName.EndsWith(".csv", StringComparison.OrdinalIgnoreCase)) return UploadProblem("Nahrát jde jen soubor s příponou .csv.");
        if (fileName.Length > 260) fileName = fileName[^260..];
        if (file.Length > PatientActivityCsv.MaxUploadBytes) return UploadProblem($"Soubor je větší než {PatientActivityCsv.MaxUploadLabel}.");
        if (file.Length == 0) return UploadProblem("Soubor je prázdný.");

        byte[] bytes;
        await using (var stream = file.OpenReadStream())
        {
            using var buffer = new MemoryStream();
            await stream.CopyToAsync(buffer, ct);
            bytes = buffer.ToArray();
        }
        var parsed = await PatientActivityCsv.ReadAsync(new MemoryStream(bytes), ct);
        // A file that can't be read (encoding, header, no readable rows) is refused whole; the current data stays.
        if (parsed.Error is not null) return UploadProblem(parsed.Error);
        return Results.Ok(await importer.UploadAsync(parsed, bytes, fileName, ct));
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

public sealed record PatientActivityRequest(
    DateTime AppointmentDateTime,
    DateTime? ActivityStartDateTime,
    DateTime? ActivityEndDateTime,
    string ActivityNameENU,
    string DimPatientID,
    string PatientFirstName,
    string AppointmentStatus,
    string AppointmentStatus1,
    string MachineId,
    string ctrPrimaryOncologistSer)
{
    public PatientActivity ToActivity() => new(AppointmentDateTime, ActivityStartDateTime, ActivityEndDateTime,
        ActivityNameENU, DimPatientID, AppointmentStatus, MachineDashboardCalculator.SuffixName(MachineId), MachineId);
}

public record PatientActivityAcceptedDto(bool Accepted);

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
