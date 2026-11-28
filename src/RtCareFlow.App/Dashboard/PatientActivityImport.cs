using System.Text.Json;
using System.Text.Json.Serialization;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using RtCareFlow.App.Data;
using RtCareFlow.App.Events;

namespace RtCareFlow.App.Dashboard;

/// <summary>Where the dashboard's appointments come from: the challenge pack's file, or an export uploaded in Import → ARIA.</summary>
[JsonConverter(typeof(JsonStringEnumConverter<PatientActivityOrigin>))]
public enum PatientActivityOrigin { Pack, Upload }

[JsonConverter(typeof(JsonStringEnumConverter<PatientActivityImportAction>))]
public enum PatientActivityImportAction { Upload, Reset }

/// <summary>The appointment data the LU dashboard computes from right now, and the recent uploads.</summary>
/// <param name="FileName">The uploaded file's name, or the pack file's name.</param>
/// <param name="Rows">Appointments read from the file (cancelled ones included).</param>
/// <param name="FirstDay">Earliest appointment day, null without data.</param>
/// <param name="LastDay">Latest appointment day, null without data.</param>
/// <param name="UploadedAt">When the active file was uploaded; null for the pack's file.</param>
/// <param name="History">The last 20 uploads and resets, newest first.</param>
public record PatientActivitySourceDto(
    PatientActivityOrigin Origin,
    string FileName,
    int Rows,
    DateOnly? FirstDay,
    DateOnly? LastDay,
    DateTime? UploadedAt,
    string? UploadedBy,
    IReadOnlyList<PatientActivityImportDto> History);

/// <summary>One upload of an ARIA export, or a reset back to the pack's data.</summary>
/// <param name="Skipped">Lines left out of the upload (unreadable appointment time or no machine).</param>
public record PatientActivityImportDto(
    long Id,
    PatientActivityImportAction Action,
    DateTime At,
    string? By,
    string? FileName,
    int Rows,
    int Skipped,
    DateOnly? FirstDay,
    DateOnly? LastDay);

/// <summary>Event payload of an upload (no patient data: counts and the date range only).</summary>
public record PatientActivityImportData(string? FileName, int Rows, int Skipped, DateOnly? FirstDay, DateOnly? LastDay);

/// <summary>
/// Import → ARIA: stores an uploaded appointment export where the dashboard reads it
/// (<see cref="DashboardOptions.UploadedPath"/>), keeps the replaced files in <c>archive/</c> and logs each upload and
/// reset as an event, which is also the upload history.
/// </summary>
public sealed class PatientActivityImporter(
    IOptions<DashboardOptions> options, MachineDashboardService dashboard, AppDbContext db, IEventLog events,
    ILogger<PatientActivityImporter> log)
{
    public const string EntityType = "PatientActivity";
    private const int HistorySize = 20;
    private const int ArchiveSize = 10;
    private static readonly SemaphoreSlim Gate = new(1, 1);
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    /// <summary>Append one appointment entity received from ARIA and audit the import without storing patient data in the event.</summary>
    public async Task ReceiveRowAsync(PatientActivityRequest request, CancellationToken ct)
    {
        await Gate.WaitAsync(ct);
        try
        {
            var path = options.Value.IncomingActivityPath;
            Directory.CreateDirectory(Path.GetDirectoryName(path)!);
            await using (var stream = new FileStream(path, FileMode.Append, FileAccess.Write, FileShare.Read,
                             4096, FileOptions.Asynchronous))
            await using (var writer = new StreamWriter(stream, new System.Text.UTF8Encoding(false)))
            {
                await writer.WriteLineAsync(JsonSerializer.Serialize(request, Json).AsMemory(), ct);
                await writer.FlushAsync(ct);
            }

            var activity = request.ToActivity();
            var data = Summary("aria-api", [activity], 0);
            AriaEventLog().Append(EventTypes.PatientActivityImported, EntityType, 0, data: data);
            await db.SaveChangesAsync(ct);
        }
        finally { Gate.Release(); }
    }

    public Task<PatientActivityImportDto> UploadFromAriaAsync(PatientActivityCsvFile parsed, ReadOnlyMemory<byte> bytes, CancellationToken ct) =>
        UploadAsync(parsed, bytes, "PatientActivity.csv", AriaEventLog(), ct);

    public Task<PatientActivityImportDto> UploadAsync(PatientActivityCsvFile parsed, ReadOnlyMemory<byte> bytes, string fileName, CancellationToken ct) =>
        UploadAsync(parsed, bytes, fileName, events, ct);

    private EventLog AriaEventLog() => new(db, new SystemActor("system:aria"), TimeProvider.System);

    private async Task<PatientActivityImportDto> UploadAsync(PatientActivityCsvFile parsed, ReadOnlyMemory<byte> bytes, string fileName,
        IEventLog eventLog, CancellationToken ct)
    {
        var data = Summary(fileName, parsed.Rows, parsed.Skipped);
        await Gate.WaitAsync(ct);
        try
        {
            var target = options.Value.UploadedPath;
            Directory.CreateDirectory(options.Value.UploadFolder);
            // Write next to the target and swap it in, so the dashboard never reads a half-written file.
            var temp = Path.Combine(options.Value.UploadFolder, $".upload-{Guid.NewGuid():N}.tmp");
            try
            {
                await File.WriteAllBytesAsync(temp, bytes, ct);
                var archived = Archive(target);
                File.Move(temp, target, overwrite: true);

                var record = eventLog.Append(EventTypes.PatientActivityImported, EntityType, 0, data: data);
                try
                {
                    await db.SaveChangesAsync(ct);
                }
                catch
                {
                    if (archived is null) File.Delete(target);
                    else File.Move(archived, target, overwrite: true);
                    throw;
                }
                log.LogInformation("ARIA appointment export uploaded: {Rows} rows, {Skipped} skipped", data.Rows, data.Skipped);
                return ToDto(record.Id, PatientActivityImportAction.Upload, record.OccurredAt, record.Actor, data);
            }
            finally
            {
                File.Delete(temp);
            }
        }
        finally
        {
            Gate.Release();
        }
    }

    /// <summary>Back to the pack's file: the uploaded one moves to the archive. Null when nothing was uploaded.</summary>
    public async Task<PatientActivityImportDto?> ResetAsync(CancellationToken ct)
    {
        await Gate.WaitAsync(ct);
        try
        {
            var target = options.Value.UploadedPath;
            if (!File.Exists(target)) return null;
            Archive(target);
            File.Delete(target);
            var data = Summary(Path.GetFileName(options.Value.PatientActivityPath), dashboard.Rows(), 0);
            var record = events.Append(EventTypes.PatientActivityReset, EntityType, 0, data: data);
            await db.SaveChangesAsync(ct);
            log.LogInformation("ARIA appointment export reset to the configured file");
            return ToDto(record.Id, PatientActivityImportAction.Reset, record.OccurredAt, record.Actor, data);
        }
        finally
        {
            Gate.Release();
        }
    }

    public async Task<PatientActivitySourceDto> SourceAsync(CancellationToken ct)
    {
        var (path, uploaded) = dashboard.ActiveFile();
        var rows = dashboard.Rows();
        var history = (await db.Events.AsNoTracking().Where(e => e.EntityType == EntityType)
                .OrderByDescending(e => e.Id).Take(HistorySize).ToListAsync(ct))
            .Select(e => ToDto(e.Id,
                e.Type == EventTypes.PatientActivityReset ? PatientActivityImportAction.Reset : PatientActivityImportAction.Upload,
                e.OccurredAt, e.Actor, ReadData(e.Payload)))
            .ToList();
        var last = uploaded ? history.FirstOrDefault(h => h.Action == PatientActivityImportAction.Upload) : null;
        var days = rows.Select(r => DateOnly.FromDateTime(r.Appointment)).ToList();
        return new PatientActivitySourceDto(
            uploaded ? PatientActivityOrigin.Upload : PatientActivityOrigin.Pack,
            last?.FileName ?? Path.GetFileName(path),
            rows.Count,
            days.Count > 0 ? days.Min() : null,
            days.Count > 0 ? days.Max() : null,
            last?.At,
            last?.By,
            history);
    }

    private static PatientActivityImportData Summary(string? fileName, IReadOnlyList<PatientActivity> rows, int skipped)
    {
        var days = rows.Select(r => DateOnly.FromDateTime(r.Appointment)).ToList();
        return new PatientActivityImportData(fileName, rows.Count, skipped,
            days.Count > 0 ? days.Min() : null, days.Count > 0 ? days.Max() : null);
    }

    private static PatientActivityImportData? ReadData(string payload)
    {
        try
        {
            using var doc = JsonDocument.Parse(payload);
            return doc.RootElement.TryGetProperty("data", out var data) ? data.Deserialize<PatientActivityImportData>(Json) : null;
        }
        catch (JsonException)
        {
            return null;
        }
    }

    private static PatientActivityImportDto ToDto(long id, PatientActivityImportAction action, DateTime at, string by,
        PatientActivityImportData? d) =>
        new(id, action, at, by, d?.FileName, d?.Rows ?? 0, d?.Skipped ?? 0, d?.FirstDay, d?.LastDay);

    /// <summary>Copies the current upload to archive/ (newest <see cref="ArchiveSize"/> kept), for audit and going back by hand.</summary>
    private string? Archive(string target)
    {
        if (!File.Exists(target)) return null;
        var folder = Path.Combine(options.Value.UploadFolder, "archive");
        Directory.CreateDirectory(folder);
        var archived = Path.Combine(folder, $"{DateTime.UtcNow:yyyyMMdd-HHmmss-fff}-PatientActivity.csv");
        File.Copy(target, archived, overwrite: true);
        foreach (var old in new DirectoryInfo(folder).GetFiles("*-PatientActivity.csv").OrderByDescending(f => f.Name).Skip(ArchiveSize))
            old.Delete();
        return archived;
    }
}
