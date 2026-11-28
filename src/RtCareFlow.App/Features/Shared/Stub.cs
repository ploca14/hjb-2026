namespace RtCareFlow.App.Features.Shared;

/// <summary>Placeholder response for contract stubs. Remove the call when the endpoint is implemented.</summary>
public static class Stub
{
    public static IResult NotImplemented(string lane) =>
        Results.Problem(statusCode: StatusCodes.Status501NotImplemented, title: "Not implemented yet", detail: $"Owned by lane {lane}.");

    /// <summary>Adds the standard error responses to an endpoint's OpenAPI description.</summary>
    public static RouteHandlerBuilder WithStandardErrors(this RouteHandlerBuilder b) =>
        b.ProducesProblem(StatusCodes.Status400BadRequest)
         .ProducesProblem(StatusCodes.Status401Unauthorized)
         .ProducesProblem(StatusCodes.Status403Forbidden)
         .ProducesProblem(StatusCodes.Status404NotFound);
}
