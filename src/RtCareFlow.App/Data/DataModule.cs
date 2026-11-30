using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using RtCareFlow.App.Auth;
using RtCareFlow.App.Domain;
using RtCareFlow.App.Events;
using RtCareFlow.App.Legacy;

namespace RtCareFlow.App.Data;

/// <summary>Lane A: database, domain services, event log, startup migration + seed.</summary>
public static class DataModule
{
    public static IServiceCollection AddData(this IServiceCollection services, IConfiguration config)
    {
        services.AddDbContext<AppDbContext>(o => o.UseSqlServer(
            config.GetConnectionString("Default"),
            sql => sql.CommandTimeout(120)));

        services.AddSingleton(TimeProvider.System);
        services.AddSingleton<IAppClock, AppClock>();
        services.AddSingleton<IWorkingCalendar, CzechWorkingCalendar>();
        services.AddScoped<IEventLog, EventLog>();
        services.AddScoped<IWorkflowService, WorkflowService>();
        services.AddScoped<IHistoryQueries, HistoryQueries>();
        services.AddLegacy();
        return services;
    }

    /// <summary>Applies migrations, seeds reference data and demo users, then loads the demo dataset.</summary>
    public static async Task InitializeDatabaseAsync(this WebApplication app)
    {
        if (BuildContext.IsOpenApiGeneration) return;
        if (app.Configuration.GetValue("Database:SkipInitialization", false)) return;

        var log = app.Services.GetRequiredService<ILoggerFactory>().CreateLogger("DatabaseInit");
        using var scope = app.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();

        // SQL Server in Docker takes a while to accept connections, especially under emulation.
        for (var attempt = 1; ; attempt++)
        {
            try
            {
                await db.Database.MigrateAsync();
                break;
            }
            catch (Exception ex) when (IsFatalDatabaseError(ex))
            {
                // Wrong login/password or no rights: retrying 30 times only hides it. One clear line, then fail fast.
                log.LogCritical("Database login failed or the account lacks the rights to create/alter the schema " +
                                "(db_owner is needed on the RtCareFlow database; SQL error {Number}). Check ConnectionStrings__Default / DB_CONNECTION_STRING.",
                    (ex as Microsoft.Data.SqlClient.SqlException)?.Number);
                throw new InvalidOperationException("Database login failed or insufficient rights (see the log line above).");
            }
            catch (Exception ex) when (attempt < 30)
            {
                log.LogWarning("Database not ready (attempt {Attempt}): {Message}", attempt, ex.Message);
                await Task.Delay(TimeSpan.FromSeconds(3));
            }
        }

        await SeedReferenceDataAsync(db);
        await SeedDemoUsersAsync(scope.ServiceProvider, db, app.Configuration);
        await scope.ServiceProvider.GetRequiredService<ILegacyImporter>().ImportIfEmptyAsync();
        if (app.Configuration.GetValue("Legacy:DemoNames", true))
        {
            var renamed = await DemoNames.ApplyAsync(db, scope.ServiceProvider.GetRequiredService<TimeProvider>());
            if (renamed > 0) log.LogInformation("Demo names: {Count} patients and staff renamed", renamed);
        }
        if (app.Configuration.GetValue("Seed:DemoForecast", true))
        {
            await DemoForecastSeed.SeedAsync(db,
                scope.ServiceProvider.GetRequiredService<IWorkflowService>(),
                scope.ServiceProvider.GetRequiredService<IEventLog>(),
                scope.ServiceProvider.GetRequiredService<IAppClock>());
        }
        var filled = await MachineExternalIds.BackfillAsync(db, scope.ServiceProvider.GetRequiredService<TimeProvider>());
        if (filled > 0) log.LogInformation("Filled the ARIA id of {Count} machines", filled);
        log.LogInformation("Database ready");
    }

    /// <summary>SQL errors that retrying cannot fix: login failed, permission denied, no access to the database.</summary>
    public static bool IsFatalDatabaseError(Exception ex) =>
        ex is Microsoft.Data.SqlClient.SqlException { Number: 18456 or 18452 or 229 or 230 or 262 or 297 or 300 or 916 or 15247 };

    private static async Task SeedReferenceDataAsync(AppDbContext db)
    {
        foreach (var def in WorkflowSteps.Definitions)
        {
            var existing = await db.StepDefinitions.FindAsync(def.Step);
            if (existing is null)
            {
                db.StepDefinitions.Add(new WorkflowStepDefinition
                {
                    Step = def.Step, Order = def.Order, DisplayName = def.DisplayName, ShortCode = def.ShortCode,
                    ResponsibleRole = def.ResponsibleRole, Scope = def.Scope, IsReportedToAria = def.IsReportedToAria,
                    DeadlineRule = def.DeadlineRule,
                });
            }
        }

        foreach (var seed in Permissions.SeedRoles)
        {
            if (await db.Roles.AnyAsync(r => r.Name == seed.Name)) continue;
            db.Roles.Add(new Role
            {
                Name = seed.Name, DisplayName = seed.DisplayName, IsSystem = true,
                Permissions = seed.Permissions.Select(p => new RolePermission { Permission = p }).ToList(),
            });
        }
        await db.SaveChangesAsync();
        await GrantNewPermissionsToAdminAsync(db);
    }

    /// <summary>
    /// The system Admin role holds every permission. A permission added after a database was seeded (e.g.
    /// <c>lookups.manage</c>) is granted to it on the next start, with a RoleUpdated event by <c>system:migration</c>.
    /// </summary>
    private static async Task GrantNewPermissionsToAdminAsync(AppDbContext db)
    {
        var admin = await db.Roles.Include(r => r.Permissions).FirstOrDefaultAsync(r => r.Name == RoleCodes.Admin && r.IsSystem);
        if (admin is null) return;
        var current = admin.Permissions.Select(p => p.Permission).ToHashSet();
        var added = Permissions.All.Select(p => p.Code).Where(c => !current.Contains(c)).ToList();
        if (added.Count == 0) return;

        admin.Permissions.AddRange(added.Select(p => new RolePermission { RoleId = admin.Id, Permission = p }));
        var events = new EventLog(db, new SystemActor("system:migration"), TimeProvider.System);
        events.Append(EventTypes.RoleUpdated, nameof(Role), admin.Id,
            changes: [new FieldChange("permissions", string.Join(",", current.Order(StringComparer.Ordinal)),
                string.Join(",", current.Concat(added).Order(StringComparer.Ordinal)))],
            data: new { added, removed = Array.Empty<string>() });
        await db.SaveChangesAsync();
    }

    /// <summary>Demo logins (contract: docs/CONTRACTS.md § Seed users). Lane A maps them to legacy people.</summary>
    public static readonly (string UserName, string FirstName, string LastName, string Role)[] DemoUsers =
    [
        ("fyzik", "Demo", "Fyzik", RoleCodes.MedicalPhysicist),
        ("lekar", "Demo", "Lékař", RoleCodes.Physician),
        ("admin", "Demo", "Admin", RoleCodes.Admin),
    ];

    private static async Task SeedDemoUsersAsync(IServiceProvider sp, AppDbContext db, IConfiguration config)
    {
        var users = sp.GetRequiredService<UserManager<User>>();
        var password = config["Seed:DemoPassword"] ?? "Demo123!";
        foreach (var (userName, first, last, roleName) in DemoUsers)
        {
            if (await users.FindByNameAsync(userName) is not null) continue;
            var role = await db.Roles.SingleAsync(r => r.Name == roleName);
            var user = new User
            {
                UserName = userName, Email = $"{userName}@rtcareflow.local", EmailConfirmed = true,
                FirstName = first, LastName = last, RoleId = role.Id, CreatedAt = DateTime.UtcNow,
            };
            var result = await users.CreateAsync(user, password);
            if (!result.Succeeded)
                throw new InvalidOperationException("Seeding demo user failed: " + string.Join("; ", result.Errors.Select(e => e.Description)));
        }
    }
}

public static class BuildContext
{
    /// <summary>True while `dotnet build` runs the app to generate openapi.json (no DB, no background jobs).</summary>
    public static bool IsOpenApiGeneration =>
        System.Reflection.Assembly.GetEntryAssembly()?.GetName().Name == "GetDocument.Insider";
}
