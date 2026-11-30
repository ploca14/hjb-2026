using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Hosting;
using RtCareFlow.App;

namespace RtCareFlow.Tests;

/// <summary>Production start-up: required settings, generated machine API keys, fail-closed.</summary>
public class StartupChecksTests
{
    private sealed class Env(string name) : IHostEnvironment
    {
        public string EnvironmentName { get; set; } = name;
        public string ApplicationName { get; set; } = "t";
        public string ContentRootPath { get; set; } = ".";
        public Microsoft.Extensions.FileProviders.IFileProvider ContentRootFileProvider { get; set; } = null!;
    }

    private static ConfigurationManager Config(params (string, string?)[] pairs)
    {
        var c = new ConfigurationManager();
        c.AddInMemoryCollection(pairs.ToDictionary(p => p.Item1, p => p.Item2));
        return c;
    }

    [Fact]
    public void MissingDatabaseNamesTheVariable()
    {
        var ex = Assert.Throws<StartupConfigException>(() =>
            StartupChecks.RequireSettings(Config(("Email:LinkBaseUrl", "https://x")), new Env("Production")));
        Assert.Contains("DB_CONNECTION_STRING", ex.Message);
    }

    [Fact]
    public void MissingPublicUrlNamesTheVariable()
    {
        var ex = Assert.Throws<StartupConfigException>(() =>
            StartupChecks.RequireSettings(Config(("ConnectionStrings:Default", "Server=x")), new Env("Production")));
        Assert.Contains("PUBLIC_URL", ex.Message);
    }

    [Fact]
    public void DevelopmentAndDemoSkipTheCheck()
    {
        StartupChecks.RequireSettings(Config(), new Env("Development"));
        StartupChecks.RequireSettings(Config(("Security:AllowDemoDefaults", "true")), new Env("Production"));
    }

    [Fact]
    public void ApiKeysAreGeneratedOnceAndReused()
    {
        var dir = Path.Combine(Path.GetTempPath(), "rtcf-keys-" + Guid.NewGuid());
        var file = Path.Combine(dir, "api-keys.json");
        try
        {
            var first = Config(("Security:GeneratedKeysFile", file), ("Intake:ApiKeys:ct-sim", ""));
            StartupChecks.EnsureApiKeys(first, new Env("Production"));
            var intake = first["Intake:ApiKeys:ct-sim"];
            var aria = first["Dashboard:ApiKeys:aria"];
            Assert.False(string.IsNullOrWhiteSpace(intake));
            Assert.False(string.IsNullOrWhiteSpace(aria));
            Assert.NotEqual(intake, aria);

            var second = Config(("Security:GeneratedKeysFile", file));
            StartupChecks.EnsureApiKeys(second, new Env("Production"));
            Assert.Equal(intake, second["Intake:ApiKeys:ct-sim"]);
            Assert.Equal(aria, second["Dashboard:ApiKeys:aria"]);
        }
        finally { if (Directory.Exists(dir)) Directory.Delete(dir, true); }
    }

    [Fact]
    public void KeysSetByTheOperatorAreNeverReplaced()
    {
        var dir = Path.Combine(Path.GetTempPath(), "rtcf-keys-" + Guid.NewGuid());
        var file = Path.Combine(dir, "api-keys.json");
        try
        {
            var c = Config(("Security:GeneratedKeysFile", file), ("Intake:ApiKeys:ct-sim", "mine"));
            StartupChecks.EnsureApiKeys(c, new Env("Production"));
            Assert.Equal("mine", c["Intake:ApiKeys:ct-sim"]);
            Assert.False(string.IsNullOrWhiteSpace(c["Dashboard:ApiKeys:aria"]));
        }
        finally { if (Directory.Exists(dir)) Directory.Delete(dir, true); }
    }

    [Fact]
    public void NoKeysAreGeneratedInDevelopment()
    {
        var c = Config();
        StartupChecks.EnsureApiKeys(c, new Env("Development"));
        Assert.Null(c["Intake:ApiKeys:ct-sim"]);
    }
}
