using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;

namespace RtCareFlow.App.Features.Ai.Widgets;

/// <summary>
/// On start: applies the AI migrations (schema "ai") and re-creates the read-only <c>widgets</c> views and the
/// <c>widget_reader</c> user. Runs after the core database initialisation, so the core tables exist.
/// </summary>
public sealed class AiWidgetsInitializer(IServiceProvider services, IConfiguration config, ILogger<AiWidgetsInitializer> log)
    : IHostedService
{
    public async Task StartAsync(CancellationToken ct)
    {
        if (config.GetValue("Database:SkipInitialization", false)) return;

        using var scope = services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AiDbContext>();
        for (var attempt = 1; ; attempt++)
        {
            try
            {
                await db.Database.MigrateAsync(ct);
                break;
            }
            catch (Exception ex) when (attempt < 10 && ex is SqlException or InvalidOperationException)
            {
                log.LogWarning("AI widgets: database not ready (attempt {Attempt}): {Message}", attempt, ex.Message);
                await Task.Delay(TimeSpan.FromSeconds(3), ct);
            }
        }

        foreach (var statement in WidgetViews.Statements)
            await db.Database.ExecuteSqlRawAsync(statement, ct);
        log.LogInformation("AI widgets: schema ready");
    }

    public Task StopAsync(CancellationToken ct) => Task.CompletedTask;
}
