using RtCareFlow.App.Auth;
using RtCareFlow.App.Domain;
using RtCareFlow.App.Features.Shared;

namespace RtCareFlow.App.Intake;

/// <summary>Lane D: CT simulation intake API, CSV folder watcher, intake review.</summary>
public static class IntakeModule
{
    public static IServiceCollection AddIntake(this IServiceCollection services, IConfiguration config)
    {
        return services;
    }

    public static IEndpointRouteBuilder MapIntakeEndpoints(this IEndpointRouteBuilder app)
    {
        // Machine-to-machine entry point. Auth: X-Api-Key header (per source system), never a user cookie.
        app.MapPost("/api/v1/ct-simulations", (CtSimulationRequest req) => Stub.NotImplemented("D"))
            .WithTags("CT intake")
            .AllowAnonymous()
            .Produces<IntakeAcceptedDto>(202)
            .ProducesValidationProblem()
            .ProducesProblem(401);

        var intake = app.MapGroup("/api/intake").WithTags("Intake");
        intake.MapGet("/", (IntakeStatus? status) => Stub.NotImplemented("D"))
            .RequirePermission(Permissions.IntakeRead).Produces<List<IntakeRecordDto>>().WithStandardErrors();
        intake.MapPost("/confirm", (IntakeDecisionRequest req) => Stub.NotImplemented("D"))
            .RequirePermission(Permissions.IntakeConfirm).Produces<List<IntakeDecisionResultDto>>().WithStandardErrors();
        intake.MapPost("/reject", (RejectIntakeRequest req) => Stub.NotImplemented("D"))
            .RequirePermission(Permissions.IntakeConfirm).Produces<List<IntakeDecisionResultDto>>().WithStandardErrors();
        intake.MapGet("/batches", () => Stub.NotImplemented("D"))
            .RequirePermission(Permissions.IntakeRead).Produces<List<IntakeBatchDto>>().WithStandardErrors();
        intake.MapPost("/batches/{id:int}/retry", (int id) => Stub.NotImplemented("D"))
            .RequirePermission(Permissions.IntakeConfirm).Produces<IntakeBatchDto>().WithStandardErrors();
        return app;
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
