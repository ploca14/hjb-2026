using System.Data.Common;
using System.Text;
using System.Text.RegularExpressions;

namespace RtCareFlow.App.Legacy;

/// <summary>
/// The customer's T-SQL scripts from the pack (`2. migrace do mssql`): the schema (`Návrh databáze.txt`) and the fill
/// scripts. They are run as-is into the `legacy` schema (`dbo.` → `legacy.`), split on `GO`.
/// </summary>
public static partial class LegacyScripts
{
    public const string Schema = "legacy";
    public const string DefaultFolder = "07-rt-careflow/2. migrace do mssql";

    public const string SchemaFile = "Návrh databáze.txt";
    /// <summary>Fill scripts in dependency order.</summary>
    public static readonly string[] FillFiles =
    [
        "Naplneni ciselniku.txt",
        "Naplneni pacientu.txt",
        "Naplneni sérií.txt",
        "Naplneni kurzu.txt",
    ];

    /// <summary>Legacy tables, children first (drop order).</summary>
    public static readonly string[] Tables = ["Kurz", "Serie", "Pacient", "Lekar", "Fyzik", "Lokalita", "Technika", "Urychlovac"];

    /// <summary>
    /// Resolves `Legacy:ScriptsPath`. An absolute path is used as is (Docker: `/pack/2. migrace do mssql`); a relative
    /// one is looked up from the content root and its parents, then from the working directory and its parents, so
    /// `dotnet run --project src/RtCareFlow.App` and the tests find `07-rt-careflow/` in the repo root.
    /// </summary>
    public static string? ResolveFolder(string? configured, string contentRoot)
    {
        var path = string.IsNullOrWhiteSpace(configured) ? DefaultFolder : configured;
        if (Path.IsPathRooted(path)) return Directory.Exists(path) ? path : null;

        foreach (var start in new[] { contentRoot, Directory.GetCurrentDirectory() })
        {
            for (var dir = new DirectoryInfo(start); dir is not null; dir = dir.Parent)
            {
                var candidate = Path.Combine(dir.FullName, path);
                if (Directory.Exists(candidate)) return candidate;
            }
        }
        return null;
    }

    /// <summary>Finds a file by name, ignoring Unicode normalisation (macOS may store "é" decomposed).</summary>
    public static string FindFile(string folder, string name)
    {
        var wanted = name.Normalize(NormalizationForm.FormC);
        return Directory.EnumerateFiles(folder)
            .FirstOrDefault(f => Path.GetFileName(f).Normalize(NormalizationForm.FormC).Equals(wanted, StringComparison.OrdinalIgnoreCase))
            ?? throw new FileNotFoundException($"Legacy script '{name}' not found in the scripts folder.");
    }

    /// <summary>Splits a script into batches on lines that contain only `GO`, and moves it into the legacy schema.</summary>
    public static IReadOnlyList<string> ToBatches(string script)
    {
        var sql = DboPrefix().Replace(script, Schema + ".");
        return GoLine().Split(sql)
            .Select(b => b.Trim())
            .Where(b => b.Length > 0 && !OnlyComments().IsMatch(b))
            .ToList();
    }

    /// <summary>Drops and recreates the legacy schema tables, then runs every fill script. Returns the batch count.</summary>
    public static async Task<int> LoadAsync(DbConnection connection, string folder, CancellationToken ct)
    {
        var batches = new List<string>
        {
            $"IF SCHEMA_ID('{Schema}') IS NULL EXEC('CREATE SCHEMA {Schema}')",
        };
        batches.AddRange(Tables.Select(t => $"IF OBJECT_ID('{Schema}.{t}', 'U') IS NOT NULL DROP TABLE {Schema}.{t}"));
        batches.AddRange(ToBatches(await File.ReadAllTextAsync(FindFile(folder, SchemaFile), ct)));
        foreach (var file in FillFiles)
            batches.AddRange(ToBatches(await File.ReadAllTextAsync(FindFile(folder, file), ct)));

        // SET IDENTITY_INSERT is per session, so every batch runs on the same open connection.
        foreach (var batch in batches)
        {
            await using var cmd = connection.CreateCommand();
            cmd.CommandText = batch;
            cmd.CommandTimeout = 120;
            await cmd.ExecuteNonQueryAsync(ct);
        }
        return batches.Count;
    }

    [GeneratedRegex(@"\[?\bdbo\]?\.", RegexOptions.IgnoreCase)]
    private static partial Regex DboPrefix();

    [GeneratedRegex(@"^\s*GO\s*;?\s*$", RegexOptions.IgnoreCase | RegexOptions.Multiline)]
    private static partial Regex GoLine();

    [GeneratedRegex(@"^(\s*--[^\n]*\n?)*\s*$")]
    private static partial Regex OnlyComments();
}
