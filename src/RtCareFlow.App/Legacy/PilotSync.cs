using System.Security.Cryptography;
using Microsoft.EntityFrameworkCore;
using RtCareFlow.App.Data;
using RtCareFlow.App.Domain;
using RtCareFlow.App.Events;

namespace RtCareFlow.App.Legacy;

public sealed partial class LegacyImporter
{
    public async Task<PilotSyncResult> SyncAccessAsync(string path, CancellationToken ct)
    {
        var snapshotPath = Path.Combine(Path.GetTempPath(), $"rtcf-{Guid.NewGuid():N}.accdb");
        var started = time.GetUtcNow().UtcDateTime;
        try
        {
            var before = File.GetLastWriteTimeUtc(path);
            await using (var file = File.OpenRead(path))
            await using (var copy = File.Create(snapshotPath))
                await file.CopyToAsync(copy, ct);
            if (File.GetLastWriteTimeUtc(path) != before) throw new IOException("Access file changed while copying.");
            await using var snapshotFile = File.OpenRead(snapshotPath);
            var hash = Convert.ToHexString(await SHA256.HashDataAsync(snapshotFile, ct));

            await using var transaction = await db.Database.BeginTransactionAsync(ct);
            await db.Database.ExecuteSqlRawAsync("""
                DECLARE @result int;
                EXEC @result = sp_getapplock @Resource = N'RT-CareFlow Pilot Sync', @LockMode = 'Exclusive',
                    @LockOwner = 'Transaction', @LockTimeout = 10000;
                IF @result < 0 THROW 50001, 'Pilot sync is busy.', 1;
                """, ct);
            var last = await db.PilotSyncRuns.OrderByDescending(x => x.Id).FirstOrDefaultAsync(ct);
            var run = new PilotSyncRun { StartedAt = started, SourceHash = hash };
            if (last?.SourceHash != hash)
            {
                var snapshot = await ReadAccessAsync(snapshotPath, ct);
                var existing = await MirrorData.LoadAsync(db, ct);
                existing.MarkMissing(snapshot);
                var mirror = new MirrorChanges(existing);
                // Free filtered keys of missing rows before attaching any replacements from the snapshot.
                mirror.CaptureChanges(db, started);
                await db.SaveChangesAsync(ct);
                var source = existing.ExcludeBirthNumberConflicts(snapshot);
                await TransformAsync(new LegacyImportRun { StartedAt = started }, source, ct, mirror);

                var open = (await db.DataIssues.Where(i => i.Status == DataIssueStatus.Open &&
                    (i.EntityType == "AccessSeries" || i.EntityType == "AccessCourse")).ToListAsync(ct))
                    .ToDictionary(i => (i.EntityType, i.EntityId, i.Rule, i.Detail));
                foreach (var issue in snapshot.Issues)
                {
                    if (open.Remove((issue.Table, issue.Id, issue.Rule, issue.Detail))) continue;
                    db.DataIssues.Add(new DataIssue
                    {
                        EntityType = issue.Table, EntityId = issue.Id, Rule = issue.Rule,
                        Detail = issue.Detail, Status = DataIssueStatus.Open, CreatedAt = started,
                    });
                }
                foreach (var issue in open.Values)
                {
                    issue.Status = DataIssueStatus.Resolved;
                    issue.ResolvedAt = started;
                }
                run.SeriesRead = snapshot.SeriesIds.Count;
                run.CoursesRead = snapshot.CourseIds.Count;
                run.Issues = snapshot.Issues.Count;
                run.Created = mirror.Created;
                run.Updated = mirror.Updated;
                run.Deleted = mirror.Deleted;
            }
            else
            {
                run.SeriesRead = last.SeriesRead;
                run.CoursesRead = last.CoursesRead;
                run.Issues = last.Issues;
            }
            run.FinishedAt = time.GetUtcNow().UtcDateTime;
            db.PilotSyncRuns.Add(run);
            await db.SaveChangesAsync(ct);
            var result = new PilotSyncResult(run.FinishedAt, run.SeriesRead, run.CoursesRead, run.Created, run.Updated, run.Deleted, run.Issues);
            if (last?.SourceHash != hash)
            {
                IEventLog events = new EventLog(db, new SystemActor(Actor), time);
                events.Append(EventTypes.PilotSynced, nameof(PilotSyncRun), run.Id, data: result);
                await db.SaveChangesAsync(ct);
            }
            await transaction.CommitAsync(ct);
            return result;
        }
        finally
        {
            File.Delete(snapshotPath);
        }
    }
}

public sealed record PilotSyncResult(DateTime FinishedAt, int SeriesRead, int CoursesRead, int Created, int Updated, int Deleted, int Issues);
