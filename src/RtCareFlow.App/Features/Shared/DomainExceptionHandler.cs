using Microsoft.AspNetCore.Diagnostics;
using RtCareFlow.App.Domain;

namespace RtCareFlow.App.Features.Shared;

/// <summary>
/// Turns <see cref="DomainException"/> into RFC 7807 problem details. Status by code:
/// <c>NotFound</c> → 404, <c>Forbidden</c> → 403, <c>Invalid…</c> / <c>Validation</c> → 400, anything else → 409.
/// The Czech message goes to <c>title</c> (shown in the UI), the code to the <c>code</c> extension.
/// </summary>
public sealed class DomainExceptionHandler(IProblemDetailsService problems) : IExceptionHandler
{
    public static int StatusFor(string code) => code switch
    {
        ErrorCodes.NotFound => StatusCodes.Status404NotFound,
        ErrorCodes.Forbidden => StatusCodes.Status403Forbidden,
        _ when code.StartsWith("Invalid", StringComparison.Ordinal) || code == ErrorCodes.Validation => StatusCodes.Status400BadRequest,
        _ => StatusCodes.Status409Conflict,
    };

    public async ValueTask<bool> TryHandleAsync(HttpContext http, Exception exception, CancellationToken ct)
    {
        if (exception is not DomainException ex) return false;
        http.Response.StatusCode = StatusFor(ex.Code);
        var details = new Microsoft.AspNetCore.Mvc.ProblemDetails
        {
            Status = http.Response.StatusCode,
            Title = ex.Message,
            Extensions = { ["code"] = ex.Code },
        };
        if (ex is ConcurrencyConflictException conflict) ConcurrencyExceptionHandler.AddWho(details, conflict.ChangedBy, conflict.ChangedAt);
        return await problems.TryWriteAsync(new ProblemDetailsContext { HttpContext = http, Exception = ex, ProblemDetails = details });
    }
}

/// <summary>DomainException codes used by lane B (lane A adds its own, e.g. NumberTaken).</summary>
public static class ErrorCodes
{
    public const string NotFound = "NotFound";
    public const string Forbidden = "Forbidden";
    public const string Validation = "Validation";
    public const string InvalidReference = "InvalidReference";
    public const string InvalidBirthNumber = "InvalidBirthNumber";
    public const string InvalidPermission = "InvalidPermission";
    public const string BirthNumberExists = "BirthNumberExists";
    public const string UserNameTaken = "UserNameTaken";
    public const string RoleNameTaken = "RoleNameTaken";
    public const string InvalidRoleCode = "InvalidRoleCode";
    public const string LookupNameTaken = "LookupNameTaken";
    public const string SystemRole = "SystemRole";
    public const string RoleInUse = "RoleInUse";
    public const string RoleMismatch = "RoleMismatch";
    public const string StepNotOpen = "StepNotOpen";
    public const string StepClosed = "StepClosed";
    public const string StepNotDone = "StepNotDone";
    public const string StepNotLastDone = "StepNotLastDone";
    public const string StepNotReopenable = "StepNotReopenable";
    public const string PatientHasSeries = "PatientHasSeries";
    public const string NotDeleted = "NotDeleted";
    public const string ConcurrencyConflict = "ConcurrencyConflict";

    public static DomainException NotFoundError(string what) => new(NotFound, $"{what} neexistuje.");
}

/// <summary>
/// A unique-index violation (SQL error 2601/2627), e.g. two parallel requests creating the same patient, is a 409,
/// never a 500. The SqlException text carries the duplicate value (a birth number), so it is not logged: the EF
/// "Update" and "Database.Command" log categories are off in appsettings.json and this handler writes no message.
/// </summary>
public sealed class DuplicateKeyExceptionHandler(IProblemDetailsService problems) : IExceptionHandler
{
    public static bool IsDuplicateKey(Exception ex) =>
        ex is Microsoft.EntityFrameworkCore.DbUpdateException { InnerException: Microsoft.Data.SqlClient.SqlException { Number: 2601 or 2627 } };

    public async ValueTask<bool> TryHandleAsync(HttpContext http, Exception exception, CancellationToken ct)
    {
        if (!IsDuplicateKey(exception)) return false;
        http.Response.StatusCode = StatusCodes.Status409Conflict;
        return await problems.TryWriteAsync(new ProblemDetailsContext
        {
            HttpContext = http,
            ProblemDetails =
            {
                Status = StatusCodes.Status409Conflict,
                Title = "Záznam se stejnou hodnotou už existuje.",
                Extensions = { ["code"] = "DuplicateKey" },
            },
        });
    }
}

/// <summary>
/// A write that lost a race on a rowversion (<see cref="Microsoft.EntityFrameworkCore.DbUpdateConcurrencyException"/>) is the
/// same 409 <c>ConcurrencyConflict</c> as an explicit version mismatch, never a 500. <c>changedBy</c>/<c>changedAt</c> come from
/// the newest event of the entity that failed. The exception text (it can carry values) is not logged or returned.
/// </summary>
public sealed class ConcurrencyExceptionHandler(IProblemDetailsService problems) : IExceptionHandler
{
    public static void AddWho(Microsoft.AspNetCore.Mvc.ProblemDetails details, string? changedBy, DateTime? changedAt)
    {
        details.Extensions["changedBy"] = changedBy;
        details.Extensions["changedAt"] = changedAt is { } at ? DateTime.SpecifyKind(at, DateTimeKind.Utc) : null;
    }

    public static bool IsConcurrency(Exception ex) => ex is Microsoft.EntityFrameworkCore.DbUpdateConcurrencyException;

    public async ValueTask<bool> TryHandleAsync(HttpContext http, Exception exception, CancellationToken ct)
    {
        if (exception is not Microsoft.EntityFrameworkCore.DbUpdateConcurrencyException ex) return false;
        string? by = null;
        DateTime? at = null;
        try
        {
            var db = http.RequestServices.GetRequiredService<Data.AppDbContext>();
            foreach (var entry in ex.Entries)
            {
                var (type, id) = entry.Entity switch
                {
                    Patient p => (nameof(Patient), p.Id),
                    Domain.Series s => (nameof(Domain.Series), s.Id),
                    Course c => (nameof(Course), c.Id),
                    WorkflowStepState w => (nameof(WorkflowStepState), w.Id),
                    _ => (null, 0),
                };
                if (type is null) continue;
                var conflict = await ConcurrencyConflictException.CreateAsync(db, type, id, ct);
                (by, at) = (conflict.ChangedBy, conflict.ChangedAt);
                break;
            }
        }
        catch (Exception) { /* the who is a courtesy; the 409 is what matters */ }

        http.Response.StatusCode = StatusCodes.Status409Conflict;
        var details = new Microsoft.AspNetCore.Mvc.ProblemDetails
        {
            Status = StatusCodes.Status409Conflict,
            Title = "Záznam mezitím upravil někdo jiný.",
            Extensions = { ["code"] = ErrorCodes.ConcurrencyConflict },
        };
        AddWho(details, by, at);
        return await problems.TryWriteAsync(new ProblemDetailsContext { HttpContext = http, ProblemDetails = details });
    }
}
