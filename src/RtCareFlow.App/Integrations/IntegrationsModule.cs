using RtCareFlow.App.Auth;
using RtCareFlow.App.Domain;
using RtCareFlow.App.Features.Shared;

namespace RtCareFlow.App.Integrations;

/// <summary>Lane D: ARIA outbox + sender, e-mail notifications, deadline job.</summary>
public static class IntegrationsModule
{
    public static IServiceCollection AddIntegrations(this IServiceCollection services, IConfiguration config)
    {
        services.AddScoped<IWorkflowNotifier, NoOpWorkflowNotifier>();
        return services;
    }

    public static IEndpointRouteBuilder MapIntegrationEndpoints(this IEndpointRouteBuilder app)
    {
        var outbox = app.MapGroup("/api/outbox").WithTags("Outbox");
        outbox.MapGet("/", (OutboxStatus? status, OutboxChannel? channel, int? take) => Stub.NotImplemented("D"))
            .RequirePermission(Permissions.OutboxRead).Produces<List<OutboxMessageDto>>().WithStandardErrors();
        outbox.MapPost("/{id:long}/retry", (long id) => Stub.NotImplemented("D"))
            .RequirePermission(Permissions.OutboxManage).Produces<OutboxMessageDto>().WithStandardErrors();

        // ARIA + e-mail log shown in the series detail side panel.
        app.MapGet("/api/series/{id:int}/integration-log", (int id) => Stub.NotImplemented("D"))
            .WithTags("Outbox").RequirePermission(Permissions.SeriesRead)
            .Produces<List<OutboxMessageDto>>().WithStandardErrors();

        app.MapPost("/api/admin/jobs/deadline-check", () => Stub.NotImplemented("D"))
            .WithTags("Jobs").RequirePermission(Permissions.JobsRun)
            .Produces<JobResultDto>().WithStandardErrors();
        return app;
    }
}

public record OutboxMessageDto(
    long Id,
    OutboxChannel Channel,
    string MessageType,
    OutboxStatus Status,
    int Attempts,
    DateTime CreatedAt,
    DateTime? NextAttemptAt,
    DateTime? SentAt,
    string? LastError,
    int? SeriesId,
    /// Czech one-line summary, e.g. "ARIA: lékař Novák Jan → pacient 8611156316".
    string Summary,
    /// The raw message JSON (for the admin outbox view).
    string Payload);

public record JobResultDto(string Job, DateTime StartedAt, int MessagesQueued);
