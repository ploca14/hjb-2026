using Microsoft.EntityFrameworkCore;
using RtCareFlow.App.Data;
using RtCareFlow.App.Domain;
using RtCareFlow.App.Features.SeriesFeature;

namespace RtCareFlow.App.Features.Statistics;

/// <summary>
/// Counts per machine / site / technique (from courses) or per physician (Contouring assignee) / physicist
/// (Planning assignee). Deleted series are ignored; "active" = not archived. Rows without a value → "Nezadáno".
/// </summary>
public sealed class StatisticsService(AppDbContext db)
{
    private record Row(int SeriesId, bool IsArchived, int? CourseId, int? Key, string? Label);

    public async Task<List<StatisticsRowDto>> GetAsync(StatisticsGroupBy groupBy, CancellationToken ct = default)
    {
        var series = db.Series.AsNoTracking().Where(s => !s.IsDeleted);
        List<Row> rows = groupBy switch
        {
            StatisticsGroupBy.Machine => await series.SelectMany(s => s.Courses.DefaultIfEmpty(),
                    (s, c) => new Row(s.Id, s.IsArchived, c == null ? null : c.Id, c == null ? null : c.MachineId, c == null || c.Machine == null ? null : c.Machine.Name))
                .ToListAsync(ct),
            StatisticsGroupBy.Site => await series.SelectMany(s => s.Courses.DefaultIfEmpty(),
                    (s, c) => new Row(s.Id, s.IsArchived, c == null ? null : c.Id, c == null ? null : c.SiteId, c == null || c.Site == null ? null : c.Site.Name))
                .ToListAsync(ct),
            StatisticsGroupBy.Technique => await series.SelectMany(s => s.Courses.DefaultIfEmpty(),
                    (s, c) => new Row(s.Id, s.IsArchived, c == null ? null : c.Id, c == null ? null : c.TechniqueId, c == null || c.Technique == null ? null : c.Technique.Name))
                .ToListAsync(ct),
            _ => await ByStepAssignee(series, groupBy == StatisticsGroupBy.Physician ? WorkflowStep.Contouring : WorkflowStep.Planning, ct),
        };

        return rows.GroupBy(r => r.Key)
            .Select(g => new StatisticsRowDto(
                g.Key,
                g.First().Label ?? "Nezadáno",
                g.Select(r => r.SeriesId).Distinct().Count(),
                g.Where(r => !r.IsArchived).Select(r => r.SeriesId).Distinct().Count(),
                g.Where(r => r.CourseId != null).Select(r => r.CourseId).Distinct().Count()))
            .OrderByDescending(r => r.SeriesCount).ThenBy(r => r.Label)
            .ToList();
    }

    private async Task<List<Row>> ByStepAssignee(IQueryable<Domain.Series> series, WorkflowStep step, CancellationToken ct)
    {
        var list = await series.Select(s => new { s.Id, s.IsArchived, Courses = s.Courses.Select(c => c.Id).ToList() }).ToListAsync(ct);
        var people = (await db.StepStates.AsNoTracking()
                .Where(x => x.Step == step && x.CourseId == null && (x.AssigneeUserId != null || x.CompletedByUserId != null))
                .Select(x => new
                {
                    x.SeriesId,
                    Id = x.AssigneeUserId ?? x.CompletedByUserId,
                    Name = x.Assignee != null ? x.Assignee.LastName + " " + x.Assignee.FirstName
                         : x.CompletedBy!.LastName + " " + x.CompletedBy.FirstName,
                })
                .ToListAsync(ct))
            .GroupBy(x => x.SeriesId).ToDictionary(g => g.Key, g => g.First());

        return list.SelectMany(s =>
        {
            var p = people.GetValueOrDefault(s.Id);
            return s.Courses.Count == 0
                ? [new Row(s.Id, s.IsArchived, null, p?.Id, p?.Name.Trim())]
                : s.Courses.Select(c => new Row(s.Id, s.IsArchived, c, p?.Id, p?.Name.Trim()));
        }).ToList();
    }
}
