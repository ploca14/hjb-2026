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
        return await problems.TryWriteAsync(new ProblemDetailsContext
        {
            HttpContext = http,
            Exception = ex,
            ProblemDetails =
            {
                Status = http.Response.StatusCode,
                Title = ex.Message,
                Extensions = { ["code"] = ex.Code },
            },
        });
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

    public static DomainException NotFoundError(string what) => new(NotFound, $"{what} neexistuje.");
}
