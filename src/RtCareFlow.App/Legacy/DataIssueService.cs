using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using RtCareFlow.App.Data;
using RtCareFlow.App.Domain;
using RtCareFlow.App.Events;

namespace RtCareFlow.App.Legacy;

/// <summary>Data issues (legacy rows that break a rule) and the migration report.</summary>
public interface IDataIssueService
{
    Task<IReadOnlyList<DataIssueDto>> ListAsync(DataIssueStatus? status, string? rule, CancellationToken ct = default);

    /// <summary>
    /// Marks an issue resolved and clears the entity's HasOpenDataIssue flag when no other issue is open for it.
    /// Throws DomainException "NotFound", "AlreadyResolved", or "StillCollides" (the number is still taken → 409).
    /// </summary>
    Task<DataIssueDto> ResolveAsync(int id, string? note, CancellationToken ct = default);

    /// <summary>The last import run's report, or null when the import never ran.</summary>
    Task<MigrationReportDto?> LastReportAsync(CancellationToken ct = default);
}

public sealed class DataIssueService(AppDbContext db, IEventLog events, ICurrentActor actor, IAppClock clock) : IDataIssueService
{
    public async Task<IReadOnlyList<DataIssueDto>> ListAsync(DataIssueStatus? status, string? rule, CancellationToken ct = default)
    {
        var query = db.DataIssues.AsNoTracking().AsQueryable();
        if (status is not null) query = query.Where(i => i.Status == status);
        if (!string.IsNullOrWhiteSpace(rule)) query = query.Where(i => i.Rule == rule);
        var issues = await query.OrderBy(i => i.Status).ThenBy(i => i.Rule).ThenBy(i => i.Id).ToListAsync(ct);
        return await ToDtosAsync(issues, ct);
    }

    public async Task<DataIssueDto> ResolveAsync(int id, string? note, CancellationToken ct = default)
    {
        var issue = await db.DataIssues.FindAsync([id], ct) ?? throw new DomainException("NotFound", "Datový problém neexistuje.");
        if (issue.Status == DataIssueStatus.Resolved)
            throw new DomainException("AlreadyResolved", "Datový problém už je vyřešený.");

        var otherOpen = await db.DataIssues.AnyAsync(i => i.Id != id && i.Status == DataIssueStatus.Open
            && i.EntityType == issue.EntityType && i.EntityId == issue.EntityId, ct);
        int? seriesId = null, patientId = null;

        switch (issue.EntityType)
        {
            case nameof(Series):
            {
                var s = await db.Series.FindAsync([issue.EntityId], ct);
                if (s is not null)
                {
                    (seriesId, patientId) = (s.Id, s.PatientId);
                    if (!otherOpen)
                    {
                        if (await db.Series.AnyAsync(o => o.Id != s.Id && o.PatientId == s.PatientId && o.Number == s.Number && !o.HasOpenDataIssue, ct))
                            throw new DomainException("StillCollides", $"Série C{s.Number} u pacienta stále koliduje s jinou sérií. Nejdřív ji přečíslujte.");
                        s.HasOpenDataIssue = false;
                        s.UpdatedAt = clock.UtcNow;
                    }
                }
                break;
            }
            case nameof(Course):
            {
                var c = await db.Courses.Include(x => x.Series).FirstOrDefaultAsync(x => x.Id == issue.EntityId, ct);
                if (c is not null)
                {
                    (seriesId, patientId) = (c.SeriesId, c.Series.PatientId);
                    if (!otherOpen)
                    {
                        if (await db.Courses.AnyAsync(o => o.Id != c.Id && o.SeriesId == c.SeriesId && o.Number == c.Number && !o.HasOpenDataIssue, ct))
                            throw new DomainException("StillCollides", $"Kurz C{c.Series.Number}.{c.Number} stále koliduje s jiným kurzem. Nejdřív ho přečíslujte.");
                        c.HasOpenDataIssue = false;
                        c.UpdatedAt = clock.UtcNow;
                    }
                }
                break;
            }
        }

        issue.Status = DataIssueStatus.Resolved;
        issue.ResolvedAt = clock.UtcNow;
        issue.ResolvedByUserId = actor.UserId;
        issue.ResolutionNote = string.IsNullOrWhiteSpace(note) ? null : note.Trim();
        events.Append(EventTypes.DataIssueResolved, nameof(DataIssue), issue.Id, seriesId, patientId,
            data: new { rule = issue.Rule, entityType = issue.EntityType, entityId = issue.EntityId }, reason: issue.ResolutionNote);
        await db.SaveChangesAsync(ct);

        return (await ToDtosAsync([issue], ct))[0];
    }

    public async Task<MigrationReportDto?> LastReportAsync(CancellationToken ct = default)
    {
        var run = await db.LegacyImportRuns.AsNoTracking().OrderByDescending(r => r.Id).FirstOrDefaultAsync(ct);
        if (run is null) return null;
        var stored = run.Succeeded ? JsonSerializer.Deserialize<MigrationReportDto>(run.Report, LegacyImporter.ReportJson) : null;
        return new MigrationReportDto(run.Id, run.StartedAt, run.FinishedAt, run.Succeeded,
            stored?.Tables ?? [], stored?.IssuesByRule ?? [], stored?.Observations ?? []);
    }

    private async Task<List<DataIssueDto>> ToDtosAsync(IReadOnlyList<DataIssue> issues, CancellationToken ct)
    {
        var seriesIds = issues.Where(i => i.EntityType == nameof(Series)).Select(i => i.EntityId).ToList();
        var courseIds = issues.Where(i => i.EntityType == nameof(Course)).Select(i => i.EntityId).ToList();
        var userIds = issues.Where(i => i.ResolvedByUserId != null).Select(i => i.ResolvedByUserId!.Value).Distinct().ToList();

        var series = await db.Series.AsNoTracking().Where(s => seriesIds.Contains(s.Id))
            .Select(s => new { s.Id, s.Number, s.LegacyCode, s.Patient.LastName, s.Patient.FirstName })
            .ToDictionaryAsync(s => s.Id, ct);
        var courses = await db.Courses.AsNoTracking().Where(c => courseIds.Contains(c.Id))
            .Select(c => new { c.Id, c.SeriesId, c.Number, c.LegacyCode, SeriesNumber = c.Series.Number, c.Series.Patient.LastName, c.Series.Patient.FirstName })
            .ToDictionaryAsync(c => c.Id, ct);
        var users = await db.Users.AsNoTracking().Where(u => userIds.Contains(u.Id))
            .Select(u => new { u.Id, u.LastName, u.FirstName })
            .ToDictionaryAsync(u => u.Id, u => $"{u.LastName} {u.FirstName}".Trim(), ct);

        return issues.Select(i =>
        {
            int? seriesId = null;
            var label = $"{i.EntityType} #{i.EntityId}";
            if (i.EntityType == nameof(Series) && series.TryGetValue(i.EntityId, out var s))
            {
                seriesId = s.Id;
                label = $"{s.LastName} {s.FirstName} – {Code($"C{s.Number}", s.LegacyCode)}";
            }
            else if (i.EntityType == nameof(Course) && courses.TryGetValue(i.EntityId, out var c))
            {
                seriesId = c.SeriesId;
                label = $"{c.LastName} {c.FirstName} – {Code($"C{c.SeriesNumber}.{c.Number}", c.LegacyCode)}";
            }
            return new DataIssueDto(i.Id, i.EntityType, i.EntityId, seriesId, label, i.Rule, DataIssueRuleInfo.DisplayName(i.Rule),
                i.Detail, i.Status, i.CreatedAt, i.ResolvedAt,
                i.ResolvedByUserId is { } uid ? users.GetValueOrDefault(uid) : null, i.ResolutionNote);
        }).ToList();

        // Show the Access name when it differs from the computed code, e.g. "C1.1 (Access: C2.1)".
        static string Code(string computed, string? legacy) =>
            legacy is null || string.Equals(legacy.Trim(), computed, StringComparison.OrdinalIgnoreCase) ? computed : $"{computed} (Access: {legacy})";
    }
}
