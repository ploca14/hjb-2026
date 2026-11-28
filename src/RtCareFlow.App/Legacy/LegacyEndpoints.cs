using RtCareFlow.App.Auth;
using RtCareFlow.App.Domain;
using RtCareFlow.App.Features.Shared;

namespace RtCareFlow.App.Legacy;

internal static class LegacyEndpoints
{
    public static void Map(IEndpointRouteBuilder app)
    {
        var issues = app.MapGroup("/api/data-issues").WithTags("Data issues").RequirePermission(Permissions.DataIssuesManage);
        issues.MapGet("/", async (DataIssueStatus? status, string? rule, IDataIssueService service, CancellationToken ct) =>
                Results.Ok(await service.ListAsync(status, rule, ct)))
            .Produces<List<DataIssueDto>>().WithStandardErrors();
        issues.MapPost("/{id:int}/resolve", async (int id, ResolveDataIssueRequest req, IDataIssueService service, CancellationToken ct) =>
            {
                try
                {
                    return Results.Ok(await service.ResolveAsync(id, req.Note, ct));
                }
                catch (DomainException ex)
                {
                    var status = ex.Code == "NotFound" ? StatusCodes.Status404NotFound : StatusCodes.Status409Conflict;
                    return Results.Problem(statusCode: status, title: ex.Message, type: ex.Code);
                }
            })
            .Produces<DataIssueDto>().ProducesProblem(StatusCodes.Status409Conflict).WithStandardErrors();

        app.MapGet("/api/admin/migration-report", async (IDataIssueService service, CancellationToken ct) =>
                await service.LastReportAsync(ct) is { } report
                    ? Results.Ok(report)
                    : Results.Problem(statusCode: StatusCodes.Status404NotFound, title: "Migrace zatím neproběhla."))
            .WithTags("Data issues").RequirePermission(Permissions.DataIssuesManage)
            .Produces<MigrationReportDto>().WithStandardErrors();
    }
}

public record DataIssueDto(
    int Id,
    string EntityType,
    int EntityId,
    int? SeriesId,
    /// Human label, e.g. "Novák Jan – C1.1".
    string EntityLabel,
    string Rule,
    /// Czech label of the rule.
    string RuleDisplayName,
    string Detail,
    DataIssueStatus Status,
    DateTime CreatedAt,
    DateTime? ResolvedAt,
    string? ResolvedByName,
    string? ResolutionNote);

public record ResolveDataIssueRequest(string? Note);

public record MigrationReportDto(
    int RunId,
    DateTime StartedAt,
    DateTime? FinishedAt,
    bool Succeeded,
    IReadOnlyList<MigrationTableCountDto> Tables,
    IReadOnlyList<MigrationRuleCountDto> IssuesByRule,
    /// Allowed-but-notable patterns (e.g. series without a course), not data issues.
    IReadOnlyList<MigrationRuleCountDto> Observations);

public record MigrationTableCountDto(string LegacyTable, string Table, int RowsRead, int RowsWritten);

public record MigrationRuleCountDto(string Rule, string DisplayName, int Count);
