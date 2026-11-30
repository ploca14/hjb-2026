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

        if (string.IsNullOrWhiteSpace(app.Configuration.GetConnectionString("Default")))
            throw new InvalidOperationException("ConnectionStrings:Default is not set. Set ConnectionStrings__Default " +
                                                "(DB_CONNECTION_STRING in docker-compose.prod.yml), see docs/NASAZENI.md.");

        // Database:AutoMigrate=false (the hospital's DBA applies deploy/sql/rtcareflow-migrations.sql): the app only
        // checks that the schema is current. Seeding below runs either way and needs data rights only.
        var autoMigrate = app.Configuration.GetValue("Database:AutoMigrate", true);

        // SQL Server in Docker takes a while to accept connections, especially under emulation.
        for (var attempt = 1; ; attempt++)
        {
            try
            {
                if (autoMigrate)
                {
                    await db.Database.MigrateAsync();
                }
                else
                {
                    var pending = (await db.Database.GetPendingMigrationsAsync()).ToList();
                    if (pending.Count > 0)
                    {
                        log.LogCritical("The database schema is not up to date ({Count} migrations missing, the newest is {Latest}) " +
                                        "and Database:AutoMigrate is false. Run deploy/sql/rtcareflow-migrations.sql on the database " +
                                        "(sqlcmd -i, as db_owner), then restart the app.",
                            pending.Count, pending[^1]);
                        throw new SchemaNotCurrentException();
                    }
                    log.LogInformation("Database schema is up to date (Database:AutoMigrate=false, nothing applied)");
                }
                break;
            }
            catch (Exception ex) when (IsFatalDatabaseError(ex))
            {
                // Wrong login/password or no rights: retrying 30 times only hides it. One clear line, then fail fast.
                log.LogCritical("Database login failed or the account lacks the rights (SQL error {Number}). With AutoMigrate " +
                                "(default) db_owner is needed on the RtCareFlow database; with Database:AutoMigrate=false " +
                                "db_datareader + db_datawriter + EXECUTE are enough. Check ConnectionStrings__Default / DB_CONNECTION_STRING.",
                    (ex as Microsoft.Data.SqlClient.SqlException)?.Number);
                throw new InvalidOperationException("Database login failed or insufficient rights (see the log line above).");
            }
            catch (Exception ex) when (attempt < 30 && ex is not SchemaNotCurrentException)
            {
                log.LogWarning("Database not ready (attempt {Attempt}): {Message}", attempt, ex.Message);
                await Task.Delay(TimeSpan.FromSeconds(3));
            }
        }

        await SeedReferenceDataAsync(db);
        await SeedAccountsAsync(scope.ServiceProvider, db, app.Configuration, app.Environment, log);
        await scope.ServiceProvider.GetRequiredService<ILegacyImporter>().ImportIfEmptyAsync();
        if (app.Configuration.GetValue("Legacy:DemoNames", false))
        {
            var renamed = await DemoNames.ApplyAsync(db, scope.ServiceProvider.GetRequiredService<TimeProvider>());
            if (renamed > 0) log.LogInformation("Demo names: {Count} patients and staff renamed", renamed);
        }
        if (app.Configuration.GetValue("Seed:DemoForecast", false))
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

    /// <summary>The built-in logins (contract: docs/CONTRACTS.md § Seed users). <c>admin</c> is always created.</summary>
    public const string AdminUserName = "admin";

    /// <summary>
    /// Demo accounts <c>fyzik</c> and <c>lekar</c> exist only in Development, the test host, or with
    /// <c>Seed:DemoUsers=true</c> (docker-compose.yml sets it). A real deployment gets <c>admin</c> only.
    /// </summary>
    public static bool DemoUsersEnabled(IHostEnvironment env, IConfiguration config) =>
        config.GetValue<bool?>("Seed:DemoUsers") ?? (env.IsDevelopment() || env.IsEnvironment("Testing"));

    private static readonly (string UserName, string FirstName, string LastName, string Role)[] DemoPeople =
    [
        ("fyzik", "Demo", "Fyzik", RoleCodes.MedicalPhysicist),
        ("lekar", "Demo", "Lékař", RoleCodes.Physician),
    ];

    /// <summary>
    /// Creates <c>admin</c> (and the demo users when enabled) that do not exist yet. The initial password is
    /// <c>Seed:DemoPassword</c> (ADMIN_PASSWORD); there is no built-in fallback, so a deployment without it refuses to
    /// start. Outside demo mode the password must meet the policy and admin has to change it at the first login.
    /// </summary>
    private static async Task SeedAccountsAsync(IServiceProvider sp, AppDbContext db, IConfiguration config, IHostEnvironment env, ILogger log)
    {
        var users = sp.GetRequiredService<UserManager<User>>();
        var demo = DemoUsersEnabled(env, config);
        var password = config["Seed:DemoPassword"];

        var wanted = new List<(string UserName, string First, string Last, string Role)>();
        if (await users.FindByNameAsync(AdminUserName) is null)
            wanted.Add(demo ? (AdminUserName, "Demo", "Admin", RoleCodes.Admin) : (AdminUserName, "", "Správce", RoleCodes.Admin));
        if (demo)
        {
            foreach (var p in DemoPeople)
                if (await users.FindByNameAsync(p.UserName) is null) wanted.Add(p);
        }
        if (wanted.Count == 0) return;

        if (string.IsNullOrEmpty(password))
            throw new InvalidOperationException("The initial password of the admin account is not set: set Seed:DemoPassword " +
                                                "(ADMIN_PASSWORD in .env.prod, at least 12 characters). There is no default password.");

        foreach (var (userName, first, last, roleName) in wanted)
        {
            var role = await db.Roles.SingleAsync(r => r.Name == roleName);
            var user = new User
            {
                UserName = userName, Email = $"{userName}@rtcareflow.local", EmailConfirmed = true,
                FirstName = first, LastName = last, RoleId = role.Id, CreatedAt = DateTime.UtcNow,
                MustChangePassword = !demo,
            };
            IdentityResult result;
            if (demo)
            {
                // Demo only: well-known short password, so the policy validators are skipped on purpose.
                user.PasswordHash = users.PasswordHasher.HashPassword(user, password);
                result = await users.CreateAsync(user);
            }
            else
            {
                result = await users.CreateAsync(user, password); // runs the password policy
            }
            if (!result.Succeeded)
                throw new InvalidOperationException("Seeding the " + userName + " account failed: " + string.Join("; ", result.Errors.Select(e => e.Description)));
            log.LogInformation("Account {UserName} created{Hint}", userName, demo ? "" : ", it must change the password at the first login");
        }
    }
}

/// <summary>Database:AutoMigrate is off and the schema lacks migrations: fatal, retrying cannot help.</summary>
public sealed class SchemaNotCurrentException()
    : InvalidOperationException("Database schema is not at the latest migration (see the log line above).");

public static class BuildContext
{
    /// <summary>True while `dotnet build` runs the app to generate openapi.json (no DB, no background jobs).</summary>
    public static bool IsOpenApiGeneration =>
        System.Reflection.Assembly.GetEntryAssembly()?.GetName().Name == "GetDocument.Insider";
}
