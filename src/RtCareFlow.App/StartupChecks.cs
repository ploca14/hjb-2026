using System.Security.Cryptography;
using System.Text.Json;
using RtCareFlow.App.Data;
using RtCareFlow.App.Integrations;

namespace RtCareFlow.App;

/// <summary>A required setting is missing. The message is one line, in Czech and English, naming the variable.</summary>
public sealed class StartupConfigException(string message) : Exception(message);

/// <summary>
/// Production start-up: checks the three required settings (database, initial admin password, public address) and
/// generates the machine API keys when the operator set none. Not enforced in Development, in the test host or with
/// <c>Security:AllowDemoDefaults=true</c> (the demo compose files), where built-in demo values apply.
/// </summary>
public static class StartupChecks
{
    private static bool Enforced(IHostEnvironment env, IConfiguration config) =>
        !BuildContext.IsOpenApiGeneration && !HostingHardening.AllowDemoDefaults(env, config);

    /// <summary>
    /// True when this is the app's own process (print one line, exit 1). In a test host the exception propagates, so
    /// tests can read it.
    /// </summary>
    public static bool IsRealProcess =>
        System.Reflection.Assembly.GetEntryAssembly()?.GetName().Name == "RtCareFlow.App";

    public static string Missing(string variable, string cs, string en) =>
        $"Chybí povinné nastavení / Missing required setting: {variable} – {cs} / {en}. " +
        "Doplňte ho do souboru .env, viz docs/NASAZENI.md. / Add it to the .env file, see docs/NASAZENI.md.";

    /// <summary>Database and public address. (The admin password is checked when the database is seeded.)</summary>
    public static void RequireSettings(IConfiguration config, IHostEnvironment env)
    {
        if (!Enforced(env, config)) return;
        if (string.IsNullOrWhiteSpace(config.GetConnectionString("Default")))
            throw new StartupConfigException(Missing("DB_CONNECTION_STRING",
                "adresa databáze (nebo COMPOSE_PROFILES=db a DB_PASSWORD pro databázi v kontejneru)",
                "database connection string (or COMPOSE_PROFILES=db and DB_PASSWORD for a database container)"));
        if (string.IsNullOrWhiteSpace(config["Email:LinkBaseUrl"]))
            throw new StartupConfigException(Missing("PUBLIC_URL",
                "adresa, na které uživatelé aplikaci otevírají, např. https://rtcareflow.nemocnice.cz",
                "the address users open the app at, e.g. https://rtcareflow.example.org"));
    }

    private static bool HasValue(IConfiguration config, string section) =>
        config.GetSection(section).GetChildren().Any(c => !string.IsNullOrWhiteSpace(c.Value));

    /// <summary>
    /// No CT intake key / ARIA ingest key configured: generate random ones on the first start and keep them in
    /// <c>Security:GeneratedKeysFile</c> (default data/api-keys.json, owner-only), so they survive restarts. A key the
    /// operator set is never replaced. Fail-closed: without this step the endpoints answer 401.
    /// </summary>
    public static void EnsureApiKeys(IConfigurationManager config, IHostEnvironment env)
    {
        if (!Enforced(env, config)) return;
        var needIntake = !HasValue(config, "Intake:ApiKeys");
        var needAria = !HasValue(config, "Dashboard:ApiKeys");
        if (!needIntake && !needAria) return;

        var path = LanePaths.Resolve(config["Security:GeneratedKeysFile"] ?? "./data/api-keys.json");
        var stored = new Dictionary<string, string>();
        try
        {
            if (File.Exists(path))
                stored = JsonSerializer.Deserialize<Dictionary<string, string>>(File.ReadAllText(path)) ?? [];
        }
        catch (Exception ex) when (ex is IOException or JsonException or UnauthorizedAccessException)
        {
            Console.Error.WriteLine($"[RT-CareFlow] Soubor {path} nelze přečíst / cannot read it: {ex.GetType().Name}. Vygeneruji nové klíče / generating new keys.");
        }

        var generated = new List<string>();
        string Key(string name, string label)
        {
            if (!stored.TryGetValue(name, out var key) || string.IsNullOrWhiteSpace(key))
            {
                key = Convert.ToBase64String(RandomNumberGenerator.GetBytes(32)).TrimEnd('=').Replace('+', '-').Replace('/', '_');
                stored[name] = key;
                generated.Add($"[RT-CareFlow] Vygenerován klíč / Generated API key – {label}: {key}");
            }
            return key;
        }

        var overrides = new Dictionary<string, string?>();
        if (needIntake) overrides["Intake:ApiKeys:ct-sim"] = Key("intake", "příjem z CT simulátoru / CT intake (X-Api-Key)");
        if (needAria) overrides["Dashboard:ApiKeys:aria"] = Key("aria", "export z ARIA pro dashboard LU / ARIA ingest (X-Api-Key)");

        if (generated.Count > 0)
        {
            try
            {
                Directory.CreateDirectory(Path.GetDirectoryName(path)!);
                File.WriteAllText(path, JsonSerializer.Serialize(stored, new JsonSerializerOptions { WriteIndented = true }));
                if (!OperatingSystem.IsWindows())
                    File.SetUnixFileMode(path, UnixFileMode.UserRead | UnixFileMode.UserWrite);
            }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
            {
                Console.Error.WriteLine($"[RT-CareFlow] Klíče nelze uložit do {path} / cannot save the keys: {ex.GetType().Name}. Po restartu budou nové.");
            }
            foreach (var line in generated) Console.WriteLine(line);
        }
        Console.WriteLine($"[RT-CareFlow] API klíče pro CT a ARIA / API keys for CT and ARIA: {path} (docker compose exec app cat {path})");
        config.AddInMemoryCollection(overrides);
    }
}
