using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Logging.Abstractions;
using RtCareFlow.App;

namespace RtCareFlow.Tests;

public class ClientAbortedExceptionHandlerTests
{
    private static readonly ClientAbortedExceptionHandler Handler = new(NullLogger<ClientAbortedExceptionHandler>.Instance);

    [Fact]
    public async Task Aborted_request_is_handled_as_499()
    {
        using var aborted = new CancellationTokenSource();
        aborted.Cancel();
        var http = new DefaultHttpContext { RequestAborted = aborted.Token };

        // SqlClient reports a cancelled command as a plain SqlException, not an OperationCanceledException.
        var handled = await Handler.TryHandleAsync(http, new InvalidOperationException("Operation cancelled by user."), default);

        Assert.True(handled);
        Assert.Equal(StatusCodes.Status499ClientClosedRequest, http.Response.StatusCode);
    }

    [Fact]
    public async Task Exception_on_a_live_request_is_left_to_the_other_handlers()
    {
        var http = new DefaultHttpContext();
        Assert.False(await Handler.TryHandleAsync(http, new OperationCanceledException(), default));
        Assert.Equal(StatusCodes.Status200OK, http.Response.StatusCode);
    }
}
