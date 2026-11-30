using Microsoft.EntityFrameworkCore;
using RtCareFlow.App.Auth;
using RtCareFlow.App.Data;

namespace RtCareFlow.App.Legacy;

public sealed record PilotMode(bool IsMirror, string AccessFolder, TimeSpan SyncInterval)
{
    public const string ReadOnlyMessage = "V pilotním provozu upravujte údaje v Accessu. Tady jsou jen k nahlédnutí.";

    public static bool IsEnabled(IConfiguration config) =>
        string.Equals(config["Pilot:Mode"], "mirror", StringComparison.OrdinalIgnoreCase);

    public static readonly IReadOnlySet<string> ReadOnlyPermissions = new HashSet<string>
    {
        Permissions.SeriesEdit, Permissions.SeriesAssign, Permissions.StepComplete, Permissions.StepOverride,
        Permissions.ArchiveManage, Permissions.SeriesDelete, Permissions.IntakeRead, Permissions.IntakeConfirm,
        Permissions.OutboxManage, Permissions.JobsRun,
    };
}

public static class PilotModule
{
    public static IServiceCollection AddPilot(this IServiceCollection services, IConfiguration config)
    {
        var pilot = new PilotMode(PilotMode.IsEnabled(config), config["Pilot:AccessFolder"] ?? "/data/access",
            TimeSpan.FromMinutes(Math.Clamp(config.GetValue("Pilot:SyncMinutes", 60), 1, 1440)));
        services.AddSingleton(pilot);
        services.AddSingleton<PilotSyncCoordinator>();
        if (pilot.IsMirror && !BuildContext.IsOpenApiGeneration) services.AddHostedService<PilotSyncWatcher>();
        return services;
    }

    public static WebApplication UsePilotWriteGate(this WebApplication app)
    {
        if (!app.Services.GetRequiredService<PilotMode>().IsMirror) return app;
        app.Use(async (context, next) =>
        {
            var endpoint = context.GetEndpoint() as RouteEndpoint;
            var path = context.Request.Path;
            var method = context.Request.Method;
            if (endpoint?.Metadata.GetMetadata<HttpMethodMetadata>() is not null
                && path.StartsWithSegments("/api")
                && !(HttpMethods.IsGet(method) || HttpMethods.IsHead(method) || HttpMethods.IsOptions(method))
                && !AllowsWrite(path))
            {
                await Results.Problem(statusCode: StatusCodes.Status409Conflict, title: PilotMode.ReadOnlyMessage,
                    type: "PilotReadOnly").ExecuteAsync(context);
                return;
            }
            await next(context);
        });
        return app;
    }

    public static IEndpointRouteBuilder MapPilotEndpoints(this IEndpointRouteBuilder app)
    {
        var pilot = app.MapGroup("/api/pilot").WithTags("Pilot");
        pilot.MapGet("/status", async (PilotMode mode, AppDbContext db, CancellationToken ct) =>
            {
                DateTime? lastSync = mode.IsMirror
                    ? await db.PilotSyncRuns.OrderByDescending(x => x.Id).Select(x => (DateTime?)x.FinishedAt).FirstOrDefaultAsync(ct)
                    : null;
                return new PilotStatusDto(mode.IsMirror, lastSync is { } time ? new DateTimeOffset(time, TimeSpan.Zero) : null);
            })
            .RequirePermission(Permissions.SeriesRead).Produces<PilotStatusDto>();
        pilot.MapPost("/sync", async (PilotMode mode, PilotSyncCoordinator sync, CancellationToken ct) =>
            {
                if (!mode.IsMirror)
                    return Results.Problem(statusCode: 409, title: "Pilotní provoz není zapnutý.");
                try
                {
                    return Results.Ok(await sync.RunAsync(force: true, ct));
                }
                catch (Exception ex) when (ex is not OperationCanceledException)
                {
                    sync.LogFailure(ex);
                    return Results.Problem(statusCode: 409,
                        title: "Data z Accessu se nepodařilo načíst. Zkontrolujte, zda je ve složce jeden soubor .accdb a jeho kopírování skončilo.");
                }
            })
            .RequirePermission(Permissions.DataIssuesManage).Produces<PilotSyncResult>().ProducesProblem(409);
        return app;
    }

    private static bool AllowsWrite(PathString path) =>
        path.StartsWithSegments("/api/users")
        || path.StartsWithSegments("/api/roles")
        || path.StartsWithSegments("/api/admin/sites")
        || path.StartsWithSegments("/api/admin/techniques")
        || path.StartsWithSegments("/api/admin/machines")
        || path.StartsWithSegments("/api/pilot/sync")
        || path.StartsWithSegments("/api/auth/login")
        || path.StartsWithSegments("/api/auth/logout")
        || path.StartsWithSegments("/api/auth/password")
        || path.StartsWithSegments("/api/auth/me/preferences")
        || path.StartsWithSegments("/api/v1/dashboard/patient-activities");
}

public sealed record PilotStatusDto(bool IsMirror, DateTimeOffset? LastSync);

public sealed class PilotSyncCoordinator(
    PilotMode mode, IServiceScopeFactory scopes, TimeProvider time, ILogger<PilotSyncCoordinator> log)
{
    private readonly SemaphoreSlim gate = new(1);
    private (string Path, long Bytes, DateTime ChangedAt)? lastFile;
    private DateTimeOffset lastSync;
    private DateTimeOffset retryAfter;

    public async Task<PilotSyncResult?> RunAsync(bool force, CancellationToken ct)
    {
        await gate.WaitAsync(ct);
        try
        {
            var now = time.GetUtcNow();
            if (!force && now < retryAfter) return null;
            var files = Directory.Exists(mode.AccessFolder)
                ? Directory.EnumerateFiles(mode.AccessFolder)
                    .Where(path => path.EndsWith(".accdb", StringComparison.OrdinalIgnoreCase)).Take(2).ToArray()
                : [];
            if (files.Length != 1)
            {
                if (!force && files.Length == 0) return null;
                throw new InvalidDataException("Expected one Access file.");
            }
            var file = new FileInfo(files[0]);
            var fingerprint = (file.FullName, file.Length, file.LastWriteTimeUtc);
            if (!force && fingerprint == lastFile && now - lastSync < mode.SyncInterval) return null;

            await using var scope = scopes.CreateAsyncScope();
            using var deadline = CancellationTokenSource.CreateLinkedTokenSource(ct);
            deadline.CancelAfter(TimeSpan.FromMinutes(5));
            PilotSyncResult result;
            try
            {
                result = await scope.ServiceProvider.GetRequiredService<LegacyImporter>().SyncAccessAsync(file.FullName, deadline.Token);
            }
            catch (OperationCanceledException) when (!ct.IsCancellationRequested)
            {
                throw new TimeoutException();
            }
            lastFile = fingerprint;
            lastSync = time.GetUtcNow();
            return result;
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            retryAfter = time.GetUtcNow().AddSeconds(30);
            throw;
        }
        finally
        {
            gate.Release();
        }
    }

    internal void LogFailure(Exception ex) =>
        log.LogWarning("Pilot Access sync failed ({ErrorType}).", ex.GetType().Name);
}

internal sealed class PilotSyncWatcher(PilotSyncCoordinator sync) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromSeconds(5));
        do
        {
            try { await sync.RunAsync(force: false, stoppingToken); }
            catch (Exception ex) when (ex is not OperationCanceledException) { sync.LogFailure(ex); }
        } while (await timer.WaitForNextTickAsync(stoppingToken));
    }
}
