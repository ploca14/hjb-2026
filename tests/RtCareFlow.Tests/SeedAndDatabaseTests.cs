using System.Net;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Security.Cryptography.X509Certificates;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using RtCareFlow.App.Auth;
using RtCareFlow.App.Data;
using RtCareFlow.App.Domain;
using RtCareFlow.App.Legacy;

namespace RtCareFlow.Tests;

/// <summary>
/// The app in Production against its own throw-away database: which accounts are seeded, when it refuses to start,
/// Database:AutoMigrate=false, LDAP and the Data Protection keys.
/// </summary>
public class SeedAndDatabaseTests
{
    private const string AdminPassword = "Initial-admin-2026";

    /// <summary>A host with its own database, environment and settings; drops the database on dispose.</summary>
    private sealed class Host(string environment, Dictionary<string, string?> settings, bool realImport = false, string? database = null)
        : WebApplicationFactory<Program>
    {
        public string Database { get; } = database ?? "RtCareFlow_Seed_" + Guid.NewGuid().ToString("N");
        public string ConnectionString => LaneDServices.ConnectionString(Database);
        private readonly string _tmp = Path.Combine(Path.GetTempPath(), "rtcf-seed-" + Guid.NewGuid().ToString("N"));

        protected override void ConfigureWebHost(IWebHostBuilder builder)
        {
            builder.UseEnvironment(environment);
            builder.UseSetting("ConnectionStrings:Default", ConnectionString);
            builder.UseSetting("Auth:KeysPath", Path.Combine(_tmp, "keys"));
            builder.UseSetting("Dashboard:UploadFolder", Path.Combine(_tmp, "aria"));
            builder.UseSetting("Dashboard:IncomingActivityPath", Path.Combine(_tmp, "aria", "incoming.ndjson"));
            builder.UseSetting("Intake:Folder", Path.Combine(_tmp, "intake"));
            builder.UseSetting("App:Today", "2026-09-14");
            builder.UseSetting("Email:LinkBaseUrl", "https://rtcareflow.test");
            foreach (var (k, v) in settings) builder.UseSetting(k, v);
            if (!realImport) builder.ConfigureTestServices(s => s.AddScoped<ILegacyImporter, NoLegacyImport>());
        }

        public async Task<List<User>> UsersAsync()
        {
            using var scope = Services.CreateScope();
            return await scope.ServiceProvider.GetRequiredService<AppDbContext>().Users.AsNoTracking().ToListAsync();
        }

        public async Task DropAsync()
        {
            await using var db = new AppDbContext(new DbContextOptionsBuilder<AppDbContext>().UseSqlServer(ConnectionString).Options);
            await db.Database.EnsureDeletedAsync();
            try { Directory.Delete(_tmp, true); } catch (IOException) { }
        }
    }

    private static Dictionary<string, string?> Prod(params (string Key, string? Value)[] more)
    {
        var d = new Dictionary<string, string?> { ["Seed:DemoPassword"] = AdminPassword };
        foreach (var (k, v) in more) d[k] = v;
        return d;
    }

    private static async Task<T> WithHost<T>(Host host, Func<Host, Task<T>> body)
    {
        try { return await body(host); }
        finally { host.Dispose(); await host.DropAsync(); }
    }

    // ---------- seed ----------

    [Fact]
    public async Task Production_seeds_only_admin_named_Spravce_and_it_must_change_the_password()
    {
        await WithHost(new Host("Production", Prod()), async host =>
        {
            var users = await host.UsersAsync();
            var admin = Assert.Single(users);
            Assert.Equal("admin", admin.UserName);
            Assert.Equal("Správce", admin.DisplayName);
            Assert.True(admin.MustChangePassword);

            var client = host.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = true });
            var login = await client.PostAsJsonAsync("/api/auth/login", new LoginRequest("admin", AdminPassword));
            Assert.Equal(HttpStatusCode.OK, login.StatusCode);
            Assert.True((await ApiFactory.Read<MeDto>(await client.GetAsync("/api/auth/me"))).MustChangePassword);
            Assert.Equal(HttpStatusCode.Forbidden, (await client.GetAsync("/api/users")).StatusCode);
            // The demo password is not a login here.
            Assert.Equal(HttpStatusCode.Unauthorized, (await host.CreateClient().PostAsJsonAsync("/api/auth/login", new LoginRequest("fyzik", "Demo123!"))).StatusCode);
            return 0;
        });
    }

    [Fact]
    public async Task Demo_mode_seeds_fyzik_and_lekar_too_without_a_forced_change()
    {
        await WithHost(new Host("Production", Prod(("Seed:DemoUsers", "true"), ("Seed:DemoPassword", "Demo123!"))), async host =>
        {
            var users = (await host.UsersAsync()).ToDictionary(u => u.UserName!);
            Assert.Equal(["admin", "fyzik", "lekar"], users.Keys.Order());
            Assert.All(users.Values, u => Assert.False(u.MustChangePassword));
            Assert.Equal("Admin Demo", users["admin"].DisplayName);
            var login = await host.CreateClient().PostAsJsonAsync("/api/auth/login", new LoginRequest("lekar", "Demo123!"));
            Assert.Equal(HttpStatusCode.OK, login.StatusCode);
            return 0;
        });
    }

    [Fact]
    public async Task Production_without_an_initial_password_refuses_to_start_and_does_not_fall_back_to_the_demo_one()
    {
        var host = new Host("Production", new Dictionary<string, string?>());
        var ex = await Record.ExceptionAsync(() => WithHost(host, async h => { _ = h.Services; return 0; }));
        Assert.NotNull(ex);
        Assert.Contains("ADMIN_PASSWORD", ex.ToString());
    }

    [Fact]
    public async Task Production_with_a_weak_initial_password_refuses_to_start()
    {
        var host = new Host("Production", Prod(("Seed:DemoPassword", "Demo123!")));
        var ex = await Record.ExceptionAsync(() => WithHost(host, async h => { _ = h.Services; return 0; }));
        Assert.NotNull(ex);
        Assert.Contains("alespoň 12 znaků", ex.ToString());
    }

    [Fact]
    public async Task An_existing_admin_needs_no_initial_password()
    {
        // The second start of a running server: the password variable may be gone, the app still starts.
        var first = new Host("Production", Prod());
        _ = first.Services;
        var second = new Host("Production", new Dictionary<string, string?>(), database: first.Database);
        try
        {
            _ = second.Services;
            Assert.Single(await second.UsersAsync());
        }
        finally { second.Dispose(); first.Dispose(); await first.DropAsync(); }
    }

    [Fact]
    public async Task Legacy_people_are_not_bound_to_demo_accounts_when_there_are_none()
    {
        if (LegacyScripts.ResolveFolder(null, AppContext.BaseDirectory) is null) return; // pack not linked
        await WithHost(new Host("Production", Prod(), realImport: true), async host =>
        {
            var users = await host.UsersAsync();
            Assert.Equal(["admin"], users.Where(u => u.UserName != null).Select(u => u.UserName!));
            Assert.Equal(41, users.Count(u => u.LegacyKey?.StartsWith("Lekar:") == true));
            Assert.All(users.Where(u => u.LegacyKey != null), u => Assert.Null(u.UserName));
            Assert.DoesNotContain(users, u => u.LastName == "Fyzik" && u.FirstName == "Demo");
            return 0;
        });
    }

    // ---------- Database:AutoMigrate ----------

    private static async Task CreateEmptyDatabaseAsync(string database)
    {
        await using var conn = new SqlConnection(LaneDServices.ConnectionString("master"));
        await conn.OpenAsync();
        await using var cmd = conn.CreateCommand();
        cmd.CommandText = $"IF DB_ID(N'{database}') IS NULL CREATE DATABASE [{database}]";
        await cmd.ExecuteNonQueryAsync();
    }

    [Fact]
    public async Task AutoMigrate_false_does_not_touch_the_schema_and_stops_when_it_is_behind()
    {
        var host = new Host("Production", Prod(("Database:AutoMigrate", "false")));
        await CreateEmptyDatabaseAsync(host.Database);
        try
        {
            var ex = await Record.ExceptionAsync(() => { _ = host.Services; return Task.CompletedTask; });
            Assert.NotNull(ex);
            Assert.Contains("not at the latest migration", ex.ToString());
            await using var db = new AppDbContext(new DbContextOptionsBuilder<AppDbContext>().UseSqlServer(host.ConnectionString).Options);
            Assert.Empty(await db.Database.GetAppliedMigrationsAsync()); // nothing was applied
            Assert.NotEmpty(await db.Database.GetPendingMigrationsAsync());
        }
        finally { host.Dispose(); await host.DropAsync(); }
    }

    [Fact]
    public async Task AutoMigrate_false_on_a_migrated_database_still_seeds_reference_data_and_admin()
    {
        var host = new Host("Production", Prod(("Database:AutoMigrate", "false")));
        await using (var db = new AppDbContext(new DbContextOptionsBuilder<AppDbContext>().UseSqlServer(host.ConnectionString).Options))
            await db.Database.MigrateAsync(); // what the DBA's script does
        await WithHost(host, async h =>
        {
            using var scope = h.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            Assert.Empty(await db.Database.GetPendingMigrationsAsync());
            Assert.NotEmpty(db.StepDefinitions);
            Assert.True(db.Roles.Any(r => r.Name == RoleCodes.Admin));
            Assert.Equal(["admin"], db.Users.Select(u => u.UserName!).ToList());
            var admin = db.Roles.Include(r => r.Permissions).Single(r => r.Name == RoleCodes.Admin);
            Assert.Equal(Permissions.All.Count, admin.Permissions.Count); // the admin grant ran
            Assert.Equal(HttpStatusCode.OK, (await h.CreateClient().GetAsync("/health/ready")).StatusCode);
            return 0;
        });
    }

    // ---------- LDAP ----------

    [Fact]
    public async Task Enabling_LDAP_refuses_to_start_with_a_clear_message()
    {
        var host = new Host("Production", Prod(("Auth:Ldap:Enabled", "true")));
        var ex = await Record.ExceptionAsync(() => WithHost(host, async h => { _ = h.Services; return 0; }));
        Assert.NotNull(ex);
        Assert.Contains("LDAP login is not implemented yet", ex.ToString());
    }

    // ---------- Data Protection keys ----------

    private static async Task<(string Keys, string Protected)> ProtectOnceAsync(Dictionary<string, string?> settings)
    {
        var keys = Path.Combine(Path.GetTempPath(), "rtcf-dp-" + Guid.NewGuid().ToString("N"));
        var config = new ConfigurationBuilder().AddInMemoryCollection(settings).Build();
        var services = new ServiceCollection();
        var dp = services.AddDataProtection().SetApplicationName("RtCareFlow").PersistKeysToFileSystem(new DirectoryInfo(keys));
        AuthModule.ProtectKeys(dp, config);
        await using var provider = services.BuildServiceProvider();
        var payload = provider.GetRequiredService<IDataProtectionProvider>().CreateProtector("test").Protect("secret");
        // A second provider over the same folder (a restart) reads it back.
        var again = new ServiceCollection();
        var dp2 = again.AddDataProtection().SetApplicationName("RtCareFlow").PersistKeysToFileSystem(new DirectoryInfo(keys));
        AuthModule.ProtectKeys(dp2, config);
        await using var provider2 = again.BuildServiceProvider();
        Assert.Equal("secret", provider2.GetRequiredService<IDataProtectionProvider>().CreateProtector("test").Unprotect(payload));
        return (keys, string.Join("\n", Directory.GetFiles(keys, "*.xml").Select(File.ReadAllText)));
    }

    [Fact]
    public async Task Keys_are_encrypted_with_the_configured_certificate()
    {
        var pfx = Path.Combine(Path.GetTempPath(), "rtcf-keys-" + Guid.NewGuid().ToString("N") + ".pfx");
        using (var rsa = RSA.Create(2048))
        {
            var req = new CertificateRequest("CN=rtcf-keys", rsa, HashAlgorithmName.SHA256, RSASignaturePadding.Pkcs1);
            using var cert = req.CreateSelfSigned(DateTimeOffset.UtcNow.AddDays(-1), DateTimeOffset.UtcNow.AddYears(5));
            File.WriteAllBytes(pfx, cert.Export(X509ContentType.Pfx, "pfx-pass"));
        }
        try
        {
            var (keys, xml) = await ProtectOnceAsync(new() { ["Auth:KeysCertificatePath"] = pfx, ["Auth:KeysCertificatePassword"] = "pfx-pass" });
            Assert.Contains("EncryptedData", xml);
            Assert.DoesNotContain("<masterKey", xml);
            Directory.Delete(keys, true);
        }
        finally { File.Delete(pfx); }
    }

    [Fact]
    public async Task Without_a_certificate_the_keys_are_plain_files_off_Windows()
    {
        if (OperatingSystem.IsWindows()) return; // DPAPI encrypts them there
        var (keys, xml) = await ProtectOnceAsync([]);
        Assert.Contains("<masterKey", xml);
        Directory.Delete(keys, true);
    }
}
