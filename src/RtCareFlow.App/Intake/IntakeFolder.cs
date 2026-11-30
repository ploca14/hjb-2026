using System.Text.Json.Serialization;
using Microsoft.EntityFrameworkCore;
using RtCareFlow.App.Data;
using RtCareFlow.App.Domain;

namespace RtCareFlow.App.Intake;

public sealed class IntakeOptions
{
    /// <summary>Folder watched for *.csv batches; processed/ and failed/ are created inside it.</summary>
    public string Folder { get; set; } = "./data/intake";
    public int PollSeconds { get; set; } = 5;
    /// <summary>System name → API key. Empty → ct-sim = demo-ct-key only when <see cref="AllowDemoKey"/>, else 401.</summary>
    public Dictionary<string, string> ApiKeys { get; set; } = [];
    /// <summary>Set from the environment (HostingHardening.AllowDemoDefaults), not from appsettings.</summary>
    public bool AllowDemoKey { get; set; }

    public string ProcessedFolder => Path.Combine(Folder, "processed");
    public string FailedFolder => Path.Combine(Folder, "failed");
}

/// <summary>How one data line of a CSV batch ended.</summary>
[JsonConverter(typeof(JsonStringEnumConverter<IntakeCsvRowOutcome>))]
public enum IntakeCsvRowOutcome
{
    /// <summary>New record in the queue.</summary>
    Queued,
    /// <summary>The same CT simulation (birth number, course, CT date) is already in the queue; nothing new was created.</summary>
    Duplicate,
    /// <summary>Invalid row, not queued.</summary>
    Rejected,
}

/// <param name="Line">1-based line number in the file (the header is line 1).</param>
/// <param name="IntakeId">The queued record (new, or the existing one for a duplicate); null when rejected.</param>
/// <param name="Errors">Czech reasons for a rejected row. Field rules only, never the values (patient data).</param>
public sealed record IntakeCsvRowResult(int Line, IntakeCsvRowOutcome Outcome, int? IntakeId, IReadOnlyList<string> Errors);

public sealed record IntakeCsvImport(IntakeBatch Batch, IReadOnlyList<IntakeCsvRowResult> Rows);

/// <summary>
/// Turns CSV batches into the intake queue: files from the intake folder, and files users upload on the Import page.
/// Both go through <see cref="IntakeCsv"/> and <see cref="ImportAsync"/>, so the rules can't drift.
/// </summary>
public sealed class IntakeFolderProcessor(
    AppDbContext db,
    IIntakeService intake,
    IAppClock clock,
    Microsoft.Extensions.Options.IOptions<IntakeOptions> options,
    ILogger<IntakeFolderProcessor> log)
{
    public const string SourceSystem = "csv-folder";
    public const string UploadSourceSystem = "csv-upload";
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
        // An uploaded file is never kept on disk, and a same-named file in failed/ belongs to the folder.
        if (batch.Source == IntakeSource.Upload)
            throw new DomainException("UploadNotRetryable", "Ručně nahraný soubor nelze zpracovat znovu. Opravte ho a nahrajte znovu.");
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
        IntakeCsvFile file;
        try
        {
            await using var stream = File.OpenRead(path);
            file = await IntakeCsv.ReadAsync(stream, ct);
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            file = IntakeCsvFile.Failed($"Zpracování selhalo: {ex.GetType().Name}");
        }

        var saved = (await ImportAsync(file, fileName, IntakeSource.CsvFolder, uploadedByUserId: null, existingBatchId, ct)).Batch;

        var target = Path.Combine(saved.Status == IntakeBatchStatus.Processed ? Options.ProcessedFolder : Options.FailedFolder, fileName);
        Directory.CreateDirectory(Path.GetDirectoryName(target)!);
        if (File.Exists(path)) File.Move(path, target, overwrite: true);
        return saved;
    }

    /// <summary>
    /// Records a batch and queues every valid row through <see cref="IIntakeService.ReceiveAsync"/> (idempotent: a row
    /// already in the queue is a <see cref="IntakeCsvRowOutcome.Duplicate"/>). A file-level error or any rejected row
    /// marks the batch Failed; the valid rows stay queued either way.
    /// </summary>
    public async Task<IntakeCsvImport> ImportAsync(IntakeCsvFile file, string fileName, IntakeSource source, int? uploadedByUserId,
        int? existingBatchId, CancellationToken ct = default)
    {
        db.ChangeTracker.Clear();
        var batch = existingBatchId is { } id
            ? await db.IntakeBatches.FirstAsync(b => b.Id == id, ct)
            : new IntakeBatch { FileName = fileName, Source = source, UploadedByUserId = uploadedByUserId };
        batch.ReceivedAt = clock.UtcNow;
        batch.RowsRead = 0;
        batch.RowsAccepted = 0;
        batch.Error = null;
        if (existingBatchId is null) db.IntakeBatches.Add(batch);
        await db.SaveChangesAsync(ct);

        var sourceSystem = source == IntakeSource.Upload ? UploadSourceSystem : SourceSystem;
        var errors = new List<string>();
        var rows = new List<IntakeCsvRowResult>();
        if (file.Error is not null) errors.Add(file.Error);
        try
        {
            foreach (var line in file.Lines)
            {
                batch.RowsRead++;
                var cols = line.Columns;
                if (cols.Length < IntakeCsv.Columns.Count)
                {
                    errors.Add($"Řádek {line.LineNumber}: očekáváno 5 sloupců oddělených {file.SeparatorInstrumental}.");
                    rows.Add(new IntakeCsvRowResult(line.LineNumber, IntakeCsvRowOutcome.Rejected, null,
                        [$"Řádek nemá 5 sloupců oddělených {file.SeparatorInstrumental}."]));
                    continue;
                }
                var valid = IntakeRules.Validate(new IntakeRow(cols[0], cols[1], cols[2], cols[3], cols[4]), out var fieldErrors);
                if (valid is null)
                {
                    // Field names and rules only – never the values (patient data).
                    errors.Add($"Řádek {line.LineNumber}: chybná pole {string.Join(", ", fieldErrors.Keys)}.");
                    rows.Add(new IntakeCsvRowResult(line.LineNumber, IntakeCsvRowOutcome.Rejected, null,
                        fieldErrors.Values.SelectMany(v => v).ToList()));
                    continue;
                }
                var receipt = await intake.ReceiveAsync(valid, source, sourceSystem, fileName, batch.Id, ct);
                batch.RowsAccepted++;
                rows.Add(new IntakeCsvRowResult(line.LineNumber,
                    receipt.Replayed ? IntakeCsvRowOutcome.Duplicate : IntakeCsvRowOutcome.Queued, receipt.Record.Id, []));
            }
        }
        catch (DbUpdateException ex)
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
        log.LogInformation("Intake batch {BatchId} ({Source}) {Status}: {Accepted}/{Read} rows",
            saved.Id, saved.Source, saved.Status, saved.RowsAccepted, saved.RowsRead);
        return new IntakeCsvImport(saved, rows);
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
