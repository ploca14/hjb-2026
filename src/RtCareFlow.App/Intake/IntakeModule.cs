using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using RtCareFlow.App.Auth;
using RtCareFlow.App.Data;
using RtCareFlow.App.Domain;
using RtCareFlow.App.Features.Shared;

namespace RtCareFlow.App.Intake;

/// <summary>Lane D: CT simulation intake API, CSV folder watcher, intake review.</summary>
public static class IntakeModule
{
    public static IServiceCollection AddIntake(this IServiceCollection services, IConfiguration config)
    {
        services.Configure<IntakeOptions>(config.GetSection("Intake"));
        services.PostConfigure<IntakeOptions>(o => o.Folder = Integrations.LanePaths.Resolve(o.Folder));
        services.AddScoped<IIntakeService, IntakeService>();
        services.AddScoped<IntakeFolderProcessor>();
        if (!BuildContext.IsOpenApiGeneration && config.GetValue("Intake:WatcherEnabled", true))
            services.AddHostedService<IntakeFolderWatcher>();
        return services;
    }

    public static IEndpointRouteBuilder MapIntakeEndpoints(this IEndpointRouteBuilder app)
    {
        // Machine-to-machine entry point. Auth: X-Api-Key header (per source system), never a user cookie.
        app.MapPost("/api/v1/ct-simulations", ReceiveCtSimulation)
            .WithTags("CT intake")
            .AllowAnonymous()
            .Accepts<CtSimulationRequest>("application/json")
            .Produces<IntakeAcceptedDto>(202)
            .ProducesValidationProblem()
            .ProducesProblem(401);

        var intake = app.MapGroup("/api/intake").WithTags("Intake");
        intake.MapGet("/", ListIntake)
            .RequirePermission(Permissions.IntakeRead).Produces<List<IntakeRecordDto>>().WithStandardErrors();
        intake.MapPost("/confirm", async (IntakeDecisionRequest req, IIntakeService svc, CancellationToken ct) =>
                Results.Ok(await svc.ConfirmAsync(req.Ids ?? [], ct)))
            .RequirePermission(Permissions.IntakeConfirm).Produces<List<IntakeDecisionResultDto>>().WithStandardErrors();
        intake.MapPost("/reject", async (RejectIntakeRequest req, IIntakeService svc, CancellationToken ct) =>
                Results.Ok(await svc.RejectAsync(req.Ids ?? [], req.Reason, ct)))
            .RequirePermission(Permissions.IntakeConfirm).Produces<List<IntakeDecisionResultDto>>().WithStandardErrors();
        intake.MapGet("/batches", async (AppDbContext db, CancellationToken ct) =>
                Results.Ok(await db.IntakeBatches.AsNoTracking().OrderByDescending(b => b.Id).Take(200)
                    .Select(b => ToDto(b)).ToListAsync(ct)))
            .RequirePermission(Permissions.IntakeRead).Produces<List<IntakeBatchDto>>().WithStandardErrors();
        intake.MapPost("/batches/{id:int}/retry", async (int id, IntakeFolderProcessor processor, CancellationToken ct) =>
                await processor.RetryAsync(id, ct) is { } batch ? Results.Ok(ToDto(batch)) : Results.NotFound())
            .RequirePermission(Permissions.IntakeConfirm).Produces<IntakeBatchDto>().WithStandardErrors();
        return app;
    }

    private static IntakeBatchDto ToDto(IntakeBatch b) =>
        new(b.Id, b.FileName, b.ReceivedAt, b.Status, b.RowsRead, b.RowsAccepted, b.Error);

    private static async Task<IResult> ListIntake(IntakeStatus? status, AppDbContext db, CancellationToken ct)
    {
        var query = db.IntakeRecords.AsNoTracking();
        if (status is not null) query = query.Where(r => r.Status == status);
        var rows = await query.OrderByDescending(r => r.Id).Take(500)
            .Select(r => new IntakeRecordDto(r.Id, r.Source, r.SourceSystem, r.RequestId, r.BatchId, r.ReceivedAt,
                r.BirthNumber, r.LastName, r.FirstName, r.CourseCode, r.CtSimulationDate, r.Status, r.Proposal, r.Error,
                r.ResolvedAt,
                db.Users.Where(u => u.Id == r.ResolvedByUserId).Select(u => u.LastName + " " + u.FirstName).FirstOrDefault(),
                r.PatientId, r.SeriesId))
            .ToListAsync(ct);
        return Results.Ok(rows);
    }

    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    private static async Task<IResult> ReceiveCtSimulation(HttpContext http, IIntakeService svc,
        IOptions<IntakeOptions> options, CancellationToken ct)
    {
        var system = IntakeApiKeys.Authenticate(http.Request.Headers["X-Api-Key"], options.Value);
        if (system is null)
            return Results.Problem(statusCode: 401, title: "Unauthorized", detail: "Chybí nebo je neplatný API klíč (hlavička X-Api-Key).");

        IntakeRow? row;
        try
        {
            row = await JsonSerializer.DeserializeAsync<IntakeRow>(http.Request.Body, Json, ct);
        }
        catch (JsonException)
        {
            return Results.ValidationProblem(new Dictionary<string, string[]> { ["body"] = ["Tělo požadavku není platný JSON."] });
        }
        if (row is null)
            return Results.ValidationProblem(new Dictionary<string, string[]> { ["body"] = ["Tělo požadavku chybí."] });

        var valid = IntakeRules.Validate(row, out var errors);
        if (valid is null) return Results.ValidationProblem(errors);

        string? requestId = http.Request.Headers["X-Request-Id"].FirstOrDefault();
        var receipt = await svc.ReceiveAsync(valid, IntakeSource.Api, system, requestId, null, ct);
        var r = receipt.Record;
        return Results.Json(new IntakeAcceptedDto(r.Id, r.Status, r.Proposal, receipt.Replayed), statusCode: 202);
    }
}

/// <summary>Machine authentication for the intake API: X-Api-Key → source system name.</summary>
public static class IntakeApiKeys
{
    public const string DevSystem = "ct-sim";
    public const string DevKey = "demo-ct-key";

    public static string? Authenticate(string? presented, IntakeOptions options)
    {
        if (string.IsNullOrEmpty(presented)) return null;
        var keys = options.ApiKeys.Count > 0 ? options.ApiKeys : new() { [DevSystem] = DevKey };
        var given = Encoding.UTF8.GetBytes(presented);
        foreach (var (system, key) in keys)
        {
            if (string.IsNullOrEmpty(key)) continue;
            if (CryptographicOperations.FixedTimeEquals(given, Encoding.UTF8.GetBytes(key))) return system;
        }
        return null;
    }
}

/// <summary>Field names as in the pack's pacient.json.</summary>
/// <param name="PatientId">Birth number (rodné číslo), 9–10 digits, no slash. Example: 8611156316</param>
/// <param name="CourseId">Course code, e.g. "C2.1" → series 2, course 1.</param>
/// <param name="CtSimDate">CT simulation date, yyyy-MM-dd.</param>
public record CtSimulationRequest(string PatientId, string LastName, string FirstName, string CourseId, DateOnly CtSimDate);

/// <param name="Replayed">True when an identical request was received before (idempotent replay).</param>
public record IntakeAcceptedDto(int IntakeId, IntakeStatus Status, IntakeProposal Proposal, bool Replayed);

public record IntakeRecordDto(
    int Id,
    IntakeSource Source,
    string SourceSystem,
    string? RequestId,
    int? BatchId,
    DateTime ReceivedAt,
    string BirthNumber,
    string LastName,
    string FirstName,
    string CourseCode,
    DateOnly CtSimulationDate,
    IntakeStatus Status,
    IntakeProposal Proposal,
    string? Error,
    DateTime? ResolvedAt,
    string? ResolvedByName,
    int? PatientId,
    int? SeriesId);

public record IntakeDecisionRequest(IReadOnlyList<int> Ids);

public record RejectIntakeRequest(IReadOnlyList<int> Ids, string? Reason);

public record IntakeDecisionResultDto(int Id, IntakeStatus Status, int? PatientId, int? SeriesId, string? Error);

public record IntakeBatchDto(
    int Id,
    string FileName,
    DateTime ReceivedAt,
    IntakeBatchStatus Status,
    int RowsRead,
    int RowsAccepted,
    string? Error);
