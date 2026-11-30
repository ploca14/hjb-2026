using Microsoft.Extensions.Logging;
using System.Collections.Concurrent;
using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using RtCareFlow.App.Auth;
using RtCareFlow.App.Data;
using RtCareFlow.App.Domain;
using RtCareFlow.App.Features.Patients;
using RtCareFlow.App.Features.SeriesFeature;
using RtCareFlow.App.Integrations;
using RtCareFlow.App.Legacy;

namespace RtCareFlow.Tests;

[CollectionDefinition("api")]
public class ApiCollection : ICollectionFixture<ApiFactory>;

/// <summary>
/// The real app against a dedicated SQL Server database (dropped and re-created per test run), with a fixed
/// "today", no legacy import, and a notifier that records calls. Override the server with env RTCF_TEST_SQL and the
/// database name with RTCF_TEST_DB (parallel worktrees on one SQL Server).
/// </summary>
public sealed class ApiFactory : WebApplicationFactory<Program>, IAsyncLifetime
{
    public static readonly DateOnly Today = new(2026, 9, 14); // Monday
    /// <summary>Password of the seeded demo users (short on purpose: the seed skips the policy in demo mode).</summary>
    public const string Password = "Demo123!";
    /// <summary>A password that meets the policy (12+ characters), for users created through the API.</summary>
    public const string StrongPassword = "Demo123Demo123!";
    public const string AriaApiKey = "test-aria-ingest-key";

    public static string ConnectionString =>
        (Environment.GetEnvironmentVariable("RTCF_TEST_SQL") ?? "Server=localhost,1433;User Id=sa;Password=RtCareFlow!2026;TrustServerCertificate=True;Encrypt=False")
        + ";Database=" + (Environment.GetEnvironmentVariable("RTCF_TEST_DB") ?? "RtCareFlow_B_Tests");

    public static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    public RecordingNotifier Notifier { get; } = new();
    /// <summary>Every log line the app wrote (formatted message + exception text), for "no birth number in the logs" checks.</summary>
    public CapturingLoggerProvider Logs { get; } = new();
    public Lookups Ids { get; private set; } = null!;

    private readonly string _keysPath = Path.Combine(Path.GetTempPath(), "rtcf-test-keys-" + Guid.NewGuid().ToString("N"));
    /// <summary>Import → ARIA uploads land here, never in the checkout's ./data.</summary>
    public string ActivityFolder { get; } = Path.Combine(Path.GetTempPath(), "rtcf-test-aria-" + Guid.NewGuid().ToString("N"));

    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        builder.UseEnvironment("Testing");
        builder.UseSetting("ConnectionStrings:Default", ConnectionString);
        builder.UseSetting("Seed:DemoPassword", Password);
        builder.UseSetting("App:Today", Today.ToString("yyyy-MM-dd"));
        builder.UseSetting("Auth:KeysPath", _keysPath);
        builder.UseSetting("Dashboard:UploadFolder", ActivityFolder);
        builder.UseSetting("Dashboard:IncomingActivityPath", Path.Combine(ActivityFolder, "incoming.ndjson"));
        builder.UseSetting("Dashboard:ApiKeys:aria", AriaApiKey);
        builder.ConfigureLogging(l => l.AddProvider(Logs));
        builder.ConfigureTestServices(s =>
        {
            // TestServer has no client IP: pretend the request comes from the local proxy, so forwarded headers apply.
            s.AddSingleton<IStartupFilter, LocalProxyStartupFilter>();
            s.AddScoped<ILegacyImporter, NoLegacyImport>();
            s.AddSingleton(Notifier);
            s.AddScoped<IWorkflowNotifier>(sp => sp.GetRequiredService<RecordingNotifier>());
        });
    }

    public async Task InitializeAsync()
    {
        await using (var db = new AppDbContext(new DbContextOptionsBuilder<AppDbContext>().UseSqlServer(ConnectionString).Options))
            await db.Database.EnsureDeletedAsync();
        _ = Services; // starts the host: migrate + seed roles, step definitions and demo users
        Ids = await SeedAsync();
    }

    public new async Task DisposeAsync()
    {
        await base.DisposeAsync();
        try { Directory.Delete(_keysPath, true); } catch (IOException) { }
        try { if (Directory.Exists(ActivityFolder)) Directory.Delete(ActivityFolder, true); } catch (IOException) { }
    }

    public record Lookups(
        int SiteBreast, int SiteHead, int TechImrt, int TechConformal, int[] Machines,
        int Fyzik, int Lekar, int Admin, int Physicist2, int Physician2, int NoPermRole);

    private async Task<Lookups> SeedAsync()
    {
        using var scope = Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var breast = new Site { Name = "Prs" };
        var head = new Site { Name = "Hlava a krk" };
        var imrt = new Technique { Name = "IMRT", PlanningDays = 3, RequiresVerification = true };
        var conformal = new Technique { Name = "3D-CRT", PlanningDays = 2, RequiresVerification = false };
        var machines = Enumerable.Range(1, 5).Select(i => new Machine { Name = $"LU{i}" }).ToList();
        db.AddRange(breast, head, imrt, conformal);
        db.AddRange(machines);

        var physicist = await db.Roles.SingleAsync(r => r.Name == RoleCodes.MedicalPhysicist);
        var physician = await db.Roles.SingleAsync(r => r.Name == RoleCodes.Physician);
        var noPerm = new Role { Name = "NoPermissions", DisplayName = "Bez oprávnění" };
        db.Roles.Add(noPerm);
        var physicist2 = new User { FirstName = "Eva", LastName = "Nová", RoleId = physicist.Id, LegacyKey = "Fyzik:900", SecurityStamp = "x" };
        var physician2 = new User { FirstName = "Petr", LastName = "Dvořák", RoleId = physician.Id, LegacyKey = "Lekar:900", ExternalId = "DR900", SecurityStamp = "y" };
        db.Users.AddRange(physicist2, physician2);
        await db.SaveChangesAsync();

        var users = await db.Users.Where(u => u.UserName != null).ToDictionaryAsync(u => u.UserName!, u => u.Id);
        return new Lookups(breast.Id, head.Id, imrt.Id, conformal.Id, machines.Select(m => m.Id).ToArray(),
            users["fyzik"], users["lekar"], users["admin"], physicist2.Id, physician2.Id, noPerm.Id);
    }

    // ---------- helpers ----------

    public async Task<HttpClient> LoginAsync(string userName, string password = Password)
    {
        var client = CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = true });
        var res = await client.PostAsJsonAsync("/api/auth/login", new LoginRequest(userName, password));
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        return client;
    }

    /// <summary>An admin-created user must change the password first; tests that only need a working login skip that step.</summary>
    public async Task ClearMustChangePasswordAsync(string userName)
    {
        using var scope = Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        await db.Users.Where(u => u.UserName == userName).ExecuteUpdateAsync(u => u.SetProperty(x => x.MustChangePassword, false));
    }

    private int _noPermCounter;

    /// <summary>A logged-in user whose role has no permissions (for the 403 paths).</summary>
    public async Task<HttpClient> NoPermissionClientAsync()
    {
        var admin = await LoginAsync("admin");
        var name = $"noperm{Interlocked.Increment(ref _noPermCounter)}_{Guid.NewGuid():N}"[..20];
        var res = await admin.PostAsJsonAsync("/api/users", new CreateUserRequest("Bez", "Práv", Ids.NoPermRole, name, StrongPassword, null, null));
        Assert.Equal(HttpStatusCode.Created, res.StatusCode);
        await ClearMustChangePasswordAsync(name);
        return await LoginAsync(name, StrongPassword);
    }

    private static int _birthSeq = Random.Shared.Next(100_000, 900_000);

    public static string NewBirthNumber() => $"99{Interlocked.Increment(ref _birthSeq):D6}{Random.Shared.Next(10, 99)}";

    public static async Task<T> Read<T>(HttpResponseMessage res, HttpStatusCode expected = HttpStatusCode.OK)
    {
        var body = await res.Content.ReadAsStringAsync();
        Assert.True(res.StatusCode == expected, $"Expected {expected}, got {(int)res.StatusCode}: {body}");
        return JsonSerializer.Deserialize<T>(body, Json)!;
    }

    /// <summary>Patient + series (+ optional IMRT course on LU1) created through the API as fyzik.</summary>
    public async Task<SeriesDetailDto> CreateSeriesAsync(HttpClient client, DateOnly? ct = null, DateOnly? contouring = null,
        DateOnly? start = null, bool withCourse = true, int? techniqueId = null, int? machineId = null)
    {
        var patient = await Read<PatientDto>(await client.PostAsJsonAsync("/api/patients",
            new CreatePatientRequest(NewBirthNumber(), "Testová", "Alena")), HttpStatusCode.Created);
        var series = await Read<SeriesDetailDto>(await client.PostAsJsonAsync($"/api/patients/{patient.Id}/series",
            new CreateSeriesRequest(null, ct ?? Today.AddDays(-3), contouring ?? Today.AddDays(1), start ?? Today.AddDays(10), null)), HttpStatusCode.Created);
        if (!withCourse) return series;
        return await Read<SeriesDetailDto>(await client.PostAsJsonAsync($"/api/series/{series.Id}/courses",
            new CreateCourseRequest(null, Ids.SiteBreast, techniqueId ?? Ids.TechImrt, machineId ?? Ids.Machines[0], null)), HttpStatusCode.Created);
    }

    public async Task<List<EventRecord>> EventsAsync(Func<IQueryable<EventRecord>, IQueryable<EventRecord>> filter)
    {
        using var scope = Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        return await filter(db.Events.AsNoTracking()).OrderBy(e => e.Id).ToListAsync();
    }

    public async Task<T> DbAsync<T>(Func<AppDbContext, Task<T>> query)
    {
        using var scope = Services.CreateScope();
        return await query(scope.ServiceProvider.GetRequiredService<AppDbContext>());
    }
}

public sealed class NoLegacyImport : ILegacyImporter
{
    public Task ImportIfEmptyAsync(CancellationToken ct = default) => Task.CompletedTask;
}

/// <summary>Records notifier calls so tests can check that events were saved before the notice (EventId &gt; 0).</summary>
public sealed class RecordingNotifier : IWorkflowNotifier
{
    public ConcurrentQueue<StepAssignmentNotice> Assigned { get; } = new();
    public ConcurrentQueue<StepCompletionNotice> Completed { get; } = new();
    public ConcurrentQueue<CourseMachineChangeNotice> MachineChanged { get; } = new();

    public Task StepAssignedAsync(StepAssignmentNotice notice, CancellationToken ct = default)
    {
        Assigned.Enqueue(notice);
        return Task.CompletedTask;
    }

    public Task StepCompletedAsync(StepCompletionNotice notice, CancellationToken ct = default)
    {
        Completed.Enqueue(notice);
        return Task.CompletedTask;
    }

    public Task CourseMachineChangedAsync(CourseMachineChangeNotice notice, CancellationToken ct = default)
    {
        MachineChanged.Enqueue(notice);
        return Task.CompletedTask;
    }
}

public sealed class LocalProxyStartupFilter : IStartupFilter
{
    public Action<IApplicationBuilder> Configure(Action<IApplicationBuilder> next) => app =>
    {
        app.Use((ctx, n) =>
        {
            ctx.Connection.RemoteIpAddress ??= System.Net.IPAddress.Loopback;
            return n();
        });
        next(app);
    };
}

public sealed class CapturingLoggerProvider : Microsoft.Extensions.Logging.ILoggerProvider
{
    public ConcurrentQueue<string> Lines { get; } = new();
    public Microsoft.Extensions.Logging.ILogger CreateLogger(string categoryName) => new CaptureLogger(categoryName, Lines);
    public void Dispose() { }

    private sealed class CaptureLogger(string category, ConcurrentQueue<string> lines) : Microsoft.Extensions.Logging.ILogger
    {
        public IDisposable? BeginScope<TState>(TState state) where TState : notnull => null;
        public bool IsEnabled(Microsoft.Extensions.Logging.LogLevel logLevel) => true;
        public void Log<TState>(Microsoft.Extensions.Logging.LogLevel logLevel, Microsoft.Extensions.Logging.EventId eventId, TState state,
            Exception? exception, Func<TState, Exception?, string> formatter) =>
            lines.Enqueue($"{logLevel} {category}: {formatter(state, exception)} {exception}");
    }
}
