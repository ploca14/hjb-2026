using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using RtCareFlow.App.Auth;
using RtCareFlow.App.Data;
using RtCareFlow.App.Domain;
using RtCareFlow.App.Features.Shared;
using RtCareFlow.App.Integrations.Aria;
using RtCareFlow.App.Legacy;

namespace RtCareFlow.App.Integrations;

/// <summary>Lane D: ARIA outbox + sender, e-mail and in-app notifications, deadline job.</summary>
public static class IntegrationsModule
{
    public static IServiceCollection AddIntegrations(this IServiceCollection services, IConfiguration config)
    {
        services.Configure<AriaOptions>(config.GetSection("Aria"));
        services.AddOptions<AriaOptions>().PostConfigure<IHostEnvironment, ILoggerFactory>((o, env, logs) =>
        {
            o.BatchFolder = LanePaths.Resolve(o.BatchFolder);
            if (HostingHardening.AllowDemoDefaults(env, config)) return;
            // Production: the built-in demo credentials are not credentials. Blank them so ARIA calls fail closed.
            var demo = new AriaOptions();
            var blanked = false;
            if (o.BaseUrl == demo.BaseUrl) { o.BaseUrl = ""; blanked = true; }
            if (o.ApiKey == demo.ApiKey) { o.ApiKey = ""; blanked = true; }
            if (o.UserName == demo.UserName) { o.UserName = ""; blanked = true; }
            if (o.Password == demo.Password) { o.Password = ""; blanked = true; }
            if (blanked)
                logs.CreateLogger("Aria").LogInformation("ARIA is not configured (Aria:BaseUrl/ApiKey/UserName/Password): ARIA messages wait as Pending until it is.");
        });
        services.Configure<SmtpOptions>(config.GetSection("Smtp"));
        services.Configure<EmailOptions>(config.GetSection("Email"));
        services.Configure<OutboxOptions>(config.GetSection("Outbox"));
        services.Configure<JobsOptions>(config.GetSection("Jobs"));

        services.AddScoped<WorkflowNotifier>();
        if (PilotMode.IsEnabled(config))
            services.AddScoped<IWorkflowNotifier, NoOpWorkflowNotifier>();
        else
            services.AddScoped<IWorkflowNotifier>(sp => sp.GetRequiredService<WorkflowNotifier>());
        services.AddHttpClient<IAriaGateway, AriaHttpGateway>((sp, http) =>
            http.Timeout = TimeSpan.FromSeconds(Math.Max(1, sp.GetRequiredService<IOptions<AriaOptions>>().Value.TimeoutSeconds)));
        services.AddSingleton<AriaBatchFileWriter>();
        services.AddSingleton<IEmailSender, SmtpEmailSender>();
        services.AddScoped<OutboxDispatcher>();
        services.AddScoped<OutboxProcessor>();
        services.AddScoped<DeadlineCheckJob>();

        if (!BuildContext.IsOpenApiGeneration && !PilotMode.IsEnabled(config))
        {
            if (config.GetValue("Outbox:Enabled", true)) services.AddHostedService<OutboxSenderService>();
            if (config.GetValue("Jobs:Enabled", true)) services.AddHostedService<DeadlineCheckScheduler>();
        }
        return services;
    }

    public static IEndpointRouteBuilder MapIntegrationEndpoints(this IEndpointRouteBuilder app)
    {
        var outbox = app.MapGroup("/api/outbox").WithTags("Outbox");
        outbox.MapGet("/", async (OutboxStatus? status, OutboxChannel? channel, int? take, AppDbContext db, CancellationToken ct) =>
            {
                var q = db.OutboxMessages.AsNoTracking();
                if (status is not null) q = q.Where(m => m.Status == status);
                if (channel is not null) q = q.Where(m => m.Channel == channel);
                var rows = await q.OrderByDescending(m => m.Id).Take(Math.Clamp(take ?? 100, 1, 1000)).ToListAsync(ct);
                return Results.Ok(rows.Select(ToDto).ToList());
            })
            .RequirePermission(Permissions.OutboxRead).Produces<List<OutboxMessageDto>>().WithStandardErrors();
        outbox.MapPost("/{id:long}/retry", async (long id, AppDbContext db, IAppClock clock, CancellationToken ct) =>
            {
                var m = await db.OutboxMessages.FirstOrDefaultAsync(x => x.Id == id, ct);
                if (m is null) return Results.NotFound();
                if (m.Status != OutboxStatus.Sent)
                {
                    m.Status = OutboxStatus.Pending;
                    m.Attempts = 0;
                    m.NextAttemptAt = clock.UtcNow;
                    await db.SaveChangesAsync(ct);
                }
                return Results.Ok(ToDto(m));
            })
            .RequirePermission(Permissions.OutboxManage).Produces<OutboxMessageDto>().WithStandardErrors();

        // ARIA + e-mail log shown in the series detail side panel.
        app.MapGet("/api/series/{id:int}/integration-log", async (int id, AppDbContext db, CancellationToken ct) =>
            {
                if (!await db.Series.AnyAsync(s => s.Id == id, ct)) return Results.NotFound();
                var rows = await db.OutboxMessages.AsNoTracking().Where(m => m.SeriesId == id).OrderByDescending(m => m.Id).ToListAsync(ct);
                return Results.Ok(rows.Select(ToDto).ToList());
            })
            .WithTags("Outbox").RequirePermission(Permissions.SeriesRead)
            .Produces<List<OutboxMessageDto>>().WithStandardErrors();

        app.MapPost("/api/admin/jobs/deadline-check", async (DeadlineCheckJob job, CancellationToken ct) => Results.Ok(await job.RunAsync(ct)))
            .WithTags("Jobs").RequirePermission(Permissions.JobsRun)
            .Produces<JobResultDto>().WithStandardErrors();

        app.MapNotificationEndpoints();
        return app;
    }

    public static OutboxMessageDto ToDto(OutboxMessage m) =>
        new(m.Id, m.Channel, m.MessageType, m.Status, m.Attempts, m.CreatedAt, m.NextAttemptAt, m.SentAt, m.LastError, m.SeriesId,
            Summarize(m), m.Payload);

    /// <summary>Czech one-line summary for the outbox / integration log.</summary>
    public static string Summarize(OutboxMessage m)
    {
        try
        {
            switch (m.Channel)
            {
                case OutboxChannel.AriaApi or OutboxChannel.AriaBatchFile:
                    var n = OutboxJson.Deserialize<AssignmentNotice>(m.Payload);
                    var role = n.Worker.Role == RoleCodes.Physician ? "lékař" : "fyzik";
                    var step = Enum.TryParse<WorkflowStep>(n.Action, out var s) ? WorkflowSteps.Get(s).DisplayName : n.Action;
                    var prefix = m.Channel == OutboxChannel.AriaApi ? "ARIA" : "ARIA dávka";
                    return $"{prefix}: {role} {n.Worker.Name} ({step}, {n.Series.Code}) → pacient {n.Patient.BirthNumber}";
                case OutboxChannel.Email:
                    var e = OutboxJson.Deserialize<EmailMessage>(m.Payload);
                    var kind = m.MessageType == OutboxMessageTypes.DailySummary ? "denní přehled" : "předání";
                    return $"E-mail ({kind}): {e.Subject.Replace("RT-CareFlow: ", "")} → {e.To}";
            }
        }
        catch (System.Text.Json.JsonException) { }
        return $"{m.Channel}: {m.MessageType}";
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

/// <param name="LateSteps">Late steps found.</param>
/// <param name="NotificationsCreated">New in-app notifications (one per late step, users who want the bell).</param>
/// <param name="EmailsQueued">New summary e-mails (one per user, users who want e-mail).</param>
public record JobResultDto(string Job, DateTime StartedAt, int LateSteps, int NotificationsCreated, int EmailsQueued);
