using Microsoft.AspNetCore.Diagnostics;

namespace RtCareFlow.App;

/// <summary>
/// A request the client gave up on (navigated away, typed the next search letter) is not a server error.
/// When <see cref="HttpContext.RequestAborted"/> is cancelled, whatever the cancellation surfaced as
/// (<see cref="OperationCanceledException"/>, an <see cref="IOException"/>, or SqlClient's
/// "Operation cancelled by user" <c>SqlException</c>) is logged at Debug and answered with 499, not 500.
/// Handled exceptions are not logged again by <c>UseExceptionHandler</c>.
/// </summary>
public sealed class ClientAbortedExceptionHandler(ILogger<ClientAbortedExceptionHandler> log) : IExceptionHandler
{
    public ValueTask<bool> TryHandleAsync(HttpContext http, Exception exception, CancellationToken ct)
    {
        if (!http.RequestAborted.IsCancellationRequested) return ValueTask.FromResult(false);

        // Path only: the query string can carry search text (names, birth numbers).
        log.LogDebug("Request {Method} {Path} aborted by the client ({ExceptionType})",
            http.Request.Method, http.Request.Path.Value, exception.GetType().Name);
        if (!http.Response.HasStarted) http.Response.StatusCode = StatusCodes.Status499ClientClosedRequest;
        return ValueTask.FromResult(true);
    }
}
