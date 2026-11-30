using System.Net.Sockets;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using RtCareFlow.App.Data;
using RtCareFlow.App.Domain;
using RtCareFlow.App.Events;
using RtCareFlow.App.Intake;
using RtCareFlow.App.Integrations;

namespace RtCareFlow.Tests;

/// <summary>Runs only when SQL Server answers (localhost:1433 by default, the shared dev container; RTCF_TEST_SQL overrides the server). Set RTCF_SKIP_SQL_TESTS=1 to skip.</summary>
public sealed class SqlFactAttribute : FactAttribute
{
    public SqlFactAttribute()
    {
        if (Environment.GetEnvironmentVariable("RTCF_SKIP_SQL_TESTS") == "1") { Skip = "RTCF_SKIP_SQL_TESTS=1"; return; }
        var (host, port) = LaneDServices.ServerEndpoint();
        try
        {
            using var tcp = new TcpClient();
            if (!tcp.ConnectAsync(host, port).Wait(TimeSpan.FromSeconds(1))) Skip = $"SQL Server not reachable on {host}:{port}";
        }
        catch (Exception) { Skip = $"SQL Server not reachable on {host}:{port}"; }
    }
}

/// <summary>Builds lane D services over a real AppDbContext (no web host).</summary>
public static class LaneDServices
{
    private const string DefaultServer = "Server=localhost,1433;User Id=sa;Password=RtCareFlow!2026;TrustServerCertificate=True;Encrypt=False";

    /// <summary>Server part of the connection string: env RTCF_TEST_SQL (without Database) or the local default.</summary>
    private static string Server => Environment.GetEnvironmentVariable("RTCF_TEST_SQL") ?? DefaultServer;

    public static string ConnectionString(string database) => $"{Server};Database={database}";

    /// <summary>Host and port from the "Server=host,port" part of <see cref="Server"/>, for the reachability probe.</summary>
    public static (string Host, int Port) ServerEndpoint()
    {
        var value = Server.Split(';').Select(p => p.Split('=', 2))
            .FirstOrDefault(p => p.Length == 2 && (p[0].Trim().Equals("Server", StringComparison.OrdinalIgnoreCase) || p[0].Trim().Equals("Data Source", StringComparison.OrdinalIgnoreCase)))?[1].Trim() ?? "localhost,1433";
        if (value.StartsWith("tcp:", StringComparison.OrdinalIgnoreCase)) value = value[4..];
        var parts = value.Split(',', 2);
        return (parts[0], parts.Length == 2 && int.TryParse(parts[1], out var port) ? port : 1433);
    }

    public static ServiceProvider Build(string connectionString, ICurrentActor actor, Action<IServiceCollection>? configure = null)
    {
        var config = new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?>
        {
            ["App:Today"] = "2026-09-21",
            ["Email:LinkBaseUrl"] = "http://localhost:5140",
        }).Build();
        var services = new ServiceCollection();
        services.AddSingleton<IConfiguration>(config);
        services.AddLogging(b => b.SetMinimumLevel(LogLevel.Warning));
        services.AddDbContext<AppDbContext>(o => o.UseSqlServer(connectionString));
        services.AddSingleton(TimeProvider.System);
        services.AddSingleton<IAppClock, AppClock>();
        services.AddSingleton<IWorkingCalendar, CzechWorkingCalendar>();
        services.AddSingleton(actor);
        services.AddScoped<IEventLog, EventLog>();
        services.AddScoped<IWorkflowService, WorkflowService>();
        services.AddScoped<IIntakeService, IntakeService>();
        services.AddScoped<WorkflowNotifier>();
        services.AddScoped<IWorkflowNotifier>(sp => sp.GetRequiredService<WorkflowNotifier>());
        services.Configure<EmailOptions>(config.GetSection("Email"));
        services.Configure<OutboxOptions>(_ => { });
        services.AddScoped<DeadlineCheckJob>();
        configure?.Invoke(services);
        return services.BuildServiceProvider();
    }

    /// <summary>Migrates the database and seeds step definitions + the three seed roles if missing.</summary>
    public static async Task PrepareAsync(AppDbContext db)
    {
        await db.Database.MigrateAsync();
        foreach (var def in WorkflowSteps.Definitions)
        {
            if (await db.StepDefinitions.FindAsync(def.Step) is null)
                db.StepDefinitions.Add(new WorkflowStepDefinition
                {
                    Step = def.Step, Order = def.Order, DisplayName = def.DisplayName, ShortCode = def.ShortCode,
                    ResponsibleRole = def.ResponsibleRole, Scope = def.Scope, IsReportedToAria = def.IsReportedToAria, DeadlineRule = def.DeadlineRule,
                });
        }
        foreach (var name in new[] { RoleCodes.Physician, RoleCodes.MedicalPhysicist, RoleCodes.Admin })
        {
            if (!await db.Roles.AnyAsync(r => r.Name == name)) db.Roles.Add(new Role { Name = name, DisplayName = name, IsSystem = true });
        }
        await db.SaveChangesAsync();
    }

    /// <summary>
    /// What lane B's assign endpoint does: set the assignee, append StepAssigned, save, call the notifier, save
    /// (the outbox rows commit together with the change).
    /// </summary>
    public static async Task<StepAssignmentNotice> AssignAsync(IServiceProvider sp, int seriesId, WorkflowStep step, int assigneeUserId)
    {
        var db = sp.GetRequiredService<AppDbContext>();
        var events = sp.GetRequiredService<IEventLog>();
        var state = await db.StepStates.FirstAsync(s => s.SeriesId == seriesId && s.Step == step);
        var assignee = await db.Users.FirstAsync(u => u.Id == assigneeUserId);
        var previous = state.AssigneeUserId;
        await using var tx = await db.Database.BeginTransactionAsync();
        state.AssigneeUserId = assigneeUserId;
        var ev = events.Append(EventTypes.StepAssigned, nameof(WorkflowStepState), state.Id, seriesId,
            data: new { step = step.ToString(), courseId = state.CourseId, previousAssigneeUserId = previous, assigneeUserId, assigneeName = assignee.DisplayName });
        await db.SaveChangesAsync();
        var notice = new StepAssignmentNotice(ev.Id, seriesId, state.Id, step, previous, assigneeUserId, ev.OccurredAt);
        await sp.GetRequiredService<IWorkflowNotifier>().StepAssignedAsync(notice);
        await db.SaveChangesAsync();
        await tx.CommitAsync();
        return notice;
    }
}

/// <summary>A user actor for tests (the "someone else" who hands a step over).</summary>
public sealed class TestActor(int? userId, string name) : ICurrentActor
{
    public int? UserId { get; } = userId;
    public string Name { get; } = name;
}
