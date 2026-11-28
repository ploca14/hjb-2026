using System.Text.Json;
using Microsoft.OpenApi;

namespace RtCareFlow.App.Features.Shared;

/// <summary>Adds request examples to the OpenAPI document (shown in Scalar at /api/docs).</summary>
public static class OpenApiExamples
{
    private static readonly JsonSerializerOptions Web = new(JsonSerializerDefaults.Web);

    public static void SetRequestExample(OpenApiOperation op, object example)
    {
        if (op.RequestBody?.Content is null) return;
        foreach (var media in op.RequestBody.Content.Values)
            media.Example = JsonSerializer.SerializeToNode(example, Web);
    }

    /// <summary>Endpoint-level helper: <c>.WithRequestExample(new { … })</c>.</summary>
    public static TBuilder WithRequestExample<TBuilder>(this TBuilder builder, object example)
        where TBuilder : IEndpointConventionBuilder =>
        builder.AddOpenApiOperationTransformer((op, _, _) =>
        {
            SetRequestExample(op, example);
            return Task.CompletedTask;
        });
}
