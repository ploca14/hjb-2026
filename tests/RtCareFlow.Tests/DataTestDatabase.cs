using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using RtCareFlow.App.Data;
using RtCareFlow.App.Legacy;

namespace RtCareFlow.Tests;

/// <summary>
/// Starts the whole app against a fresh, throw-away SQL Server database (migrate → seed → legacy import), like a
/// fresh `docker compose up`. Uses the shared dev SQL Server (`docker compose up -d db`); override the server with
/// the env var RTCF_TEST_SQL (a connection string without Database).
/// </summary>
public sealed class DataTestDatabase : WebApplicationFactory<Program>, IAsyncLifetime
{
    private const string DefaultServer = "Server=localhost,1433;User Id=sa;Password=RtCareFlow!2026;TrustServerCertificate=True;Encrypt=False";

    public string ConnectionString { get; } =
        $"{Environment.GetEnvironmentVariable("RTCF_TEST_SQL") ?? DefaultServer};Database=RtCareFlow_Test_{Guid.NewGuid():N}";

    /// <summary>True when the MOÚ pack (gitignored) is linked into the repo root, so the import has data.</summary>
    public bool HasPack { get; } = LegacyScripts.ResolveFolder(null, AppContext.BaseDirectory) is not null;

    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        builder.UseEnvironment("Development");
        builder.UseSetting("ConnectionStrings:Default", ConnectionString);
        builder.UseSetting("App:Today", "2026-09-11");
    }

    public async Task InitializeAsync()
    {
        // Building the server runs InitializeDatabaseAsync (migrations, seed, legacy import).
        _ = Server;
        await Task.CompletedTask;
    }

    public AsyncServiceScope Scope() => Services.CreateAsyncScope();

    async Task IAsyncLifetime.DisposeAsync()
    {
        await using (var scope = Scope())
        {
            await scope.ServiceProvider.GetRequiredService<AppDbContext>().Database.EnsureDeletedAsync();
        }
        await base.DisposeAsync();
    }
}

[CollectionDefinition(Name)]
public sealed class DataDatabaseCollection : ICollectionFixture<DataTestDatabase>
{
    public const string Name = "SQL Server database";
}
