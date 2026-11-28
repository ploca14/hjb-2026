using System.Text;
using Microsoft.EntityFrameworkCore;
using RtCareFlow.App.Data;
using RtCareFlow.App.Domain;

namespace RtCareFlow.App.Intake;

public sealed class IntakeOptions
{
    /// <summary>Folder watched for *.csv batches; processed/ and failed/ are created inside it.</summary>
    public string Folder { get; set; } = "./data/intake";
    public int PollSeconds { get; set; } = 5;
    /// <summary>System name → API key. Empty → dev default ct-sim = demo-ct-key.</summary>
    public Dictionary<string, string> ApiKeys { get; set; } = [];

    public string ProcessedFolder => Path.Combine(Folder, "processed");
    public string FailedFolder => Path.Combine(Folder, "failed");
}

/// <summary>Processes CSV batch files from the intake folder into the intake queue.</summary>
public sealed class IntakeFolderProcessor(
    AppDbContext db,
    IIntakeService intake,
    IAppClock clock,
    Microsoft.Extensions.Options.IOptions<IntakeOptions> options,
    ILogger<IntakeFolderProcessor> log)
{
    public const string SourceSystem = "csv-folder";
    /// <summary>Comma-separated only; a file using ';' fails on the header and goes to failed/.</summary>
    public const char Separator = ',';
    public const string ExpectedHeader = "PatientId,LastName,FirstName,CourseId,CtSimDate";
    private IntakeOptions Options => options.Value;

    /// <summary>Picks up every *.csv in the folder. Returns the number of files handled.</summary>
    public async Task<int> ScanAsync(CancellationToken ct = default)
    {
        if (!Directory.Exists(Options.Folder)) Directory.CreateDirectory(Options.Folder);
        var files = Directory.GetFiles(Options.Folder, "*.csv").OrderBy(f => f, StringComparer.Ordinal).ToList();
        foreach (var file in files)
        {
            if (IsLocked(file)) continue; // still being written
            await ProcessFileAsync(file, existingBatchId: null, ct);
        }
        return files.Count;
    }

    /// <summary>Moves a failed batch file back into the intake folder and processes it again.</summary>
    public async Task<IntakeBatch?> RetryAsync(int batchId, CancellationToken ct = default)
    {
        var batch = await db.IntakeBatches.FirstOrDefaultAsync(b => b.Id == batchId, ct);
        if (batch is null) return null;
        var failedPath = Path.Combine(Options.FailedFolder, batch.FileName);
        var inboxPath = Path.Combine(Options.Folder, batch.FileName);
        if (File.Exists(failedPath))
        {
            File.Move(failedPath, inboxPath, overwrite: true);
        }
        else if (!File.Exists(inboxPath))
        {
            batch.Error = "Soubor už není ve složce failed/ – nelze opakovat.";
            await db.SaveChangesAsync(ct);
            return batch;
        }
        return await ProcessFileAsync(inboxPath, batch.Id, ct);
    }

    private async Task<IntakeBatch> ProcessFileAsync(string path, int? existingBatchId, CancellationToken ct)
    {
        var fileName = Path.GetFileName(path);
        db.ChangeTracker.Clear();
        var batch = existingBatchId is { } id ? await db.IntakeBatches.FirstAsync(b => b.Id == id, ct) : new IntakeBatch { FileName = fileName };
        batch.ReceivedAt = clock.UtcNow;
        batch.RowsRead = 0;
        batch.RowsAccepted = 0;
        batch.Error = null;
        if (existingBatchId is null) db.IntakeBatches.Add(batch);
        await db.SaveChangesAsync(ct);

        var errors = new List<string>();
        try
        {
            var lines = (await File.ReadAllLinesAsync(path, Encoding.UTF8, ct))
                .Select(l => l.TrimStart('﻿').TrimEnd('\r')).ToList();
            var header = lines.FirstOrDefault()?.Trim();
            if (header is not null && header.Contains(';'))
            {
                errors.Add($"Soubor je oddělený středníky; použijte čárky. Očekávaná hlavička: {ExpectedHeader}");
            }
            else if (!string.Equals(header, ExpectedHeader, StringComparison.OrdinalIgnoreCase))
            {
                errors.Add($"Neplatná hlavička, očekáváno: {ExpectedHeader}");
            }
            else
            {
                for (var i = 1; i < lines.Count; i++)
                {
                    if (string.IsNullOrWhiteSpace(lines[i])) continue;
                    batch.RowsRead++;
                    var cols = lines[i].Split(Separator);
                    if (cols.Length < 5)
                    {
                        errors.Add($"Řádek {i + 1}: očekáváno 5 sloupců oddělených čárkou.");
                        continue;
                    }
                    var valid = IntakeRules.Validate(new IntakeRow(cols[0], cols[1], cols[2], cols[3], cols[4]), out var fieldErrors);
                    if (valid is null)
                    {
                        // Field names only – never the values (patient data).
                        errors.Add($"Řádek {i + 1}: chybná pole {string.Join(", ", fieldErrors.Keys)}.");
                        continue;
                    }
                    await intake.ReceiveAsync(valid, IntakeSource.CsvFolder, SourceSystem, fileName, batch.Id, ct);
                    batch.RowsAccepted++;
                }
                if (batch.RowsRead == 0) errors.Add("Soubor neobsahuje žádné řádky.");
            }
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or DbUpdateException)
        {
            errors.Add($"Zpracování selhalo: {ex.GetType().Name}");
        }

        db.ChangeTracker.Clear();
        var saved = await db.IntakeBatches.FirstAsync(b => b.Id == batch.Id, ct);
        saved.RowsRead = batch.RowsRead;
        saved.RowsAccepted = batch.RowsAccepted;
        saved.Status = errors.Count == 0 ? IntakeBatchStatus.Processed : IntakeBatchStatus.Failed;
        saved.Error = errors.Count == 0 ? null : string.Join(" ", errors.Take(10));
        await db.SaveChangesAsync(ct);

        var target = Path.Combine(saved.Status == IntakeBatchStatus.Processed ? Options.ProcessedFolder : Options.FailedFolder, fileName);
        Directory.CreateDirectory(Path.GetDirectoryName(target)!);
        if (File.Exists(path)) File.Move(path, target, overwrite: true);
        log.LogInformation("Intake batch {BatchId} {Status}: {Accepted}/{Read} rows", saved.Id, saved.Status, saved.RowsAccepted, saved.RowsRead);
        return saved;
    }

    private static bool IsLocked(string path)
    {
        try
        {
            using var _ = File.Open(path, FileMode.Open, FileAccess.Read, FileShare.None);
            return false;
        }
        catch (IOException)
        {
            return true;
        }
    }
}

/// <summary>Polls the intake folder every Intake:PollSeconds.</summary>
public sealed class IntakeFolderWatcher(IServiceScopeFactory scopes, Microsoft.Extensions.Options.IOptions<IntakeOptions> options,
    ILogger<IntakeFolderWatcher> log) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        log.LogInformation("Watching intake folder {Folder}", Path.GetFullPath(options.Value.Folder));
        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                using var scope = scopes.CreateScope();
                await scope.ServiceProvider.GetRequiredService<IntakeFolderProcessor>().ScanAsync(stoppingToken);
            }
            catch (Exception ex) when (ex is not OperationCanceledException)
            {
                // Type only: DB/IO messages can contain key values (birth numbers).
                log.LogWarning("Intake folder scan failed: {Error}", ex.GetType().Name);
            }
            await Task.Delay(TimeSpan.FromSeconds(Math.Max(1, options.Value.PollSeconds)), stoppingToken);
        }
    }
}
