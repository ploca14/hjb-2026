using System.Globalization;
using System.Text;
using Microsoft.EntityFrameworkCore;
using RtCareFlow.App.Data;
using RtCareFlow.App.Domain;
using RtCareFlow.App.Events;
using RtCareFlow.App.Features.Shared;
using SeriesEntity = RtCareFlow.App.Domain.Series;

namespace RtCareFlow.App.Features.SeriesFeature;

/// <summary>Query parameters shared by the series list and the CSV export.</summary>
public record SeriesQuery(SeriesFilter Filter, int? MachineId, string? Search, SeriesSort Sort, int? CallerUserId);

/// <summary>
/// Read side of series: list (filters from CONTRACTS.md § 5, KPIs, highlights, step strip), detail and CSV export.
/// Filters that depend on step states and "today" are evaluated in memory over the (small) active set; search,
/// machine and archive state are pushed to SQL.
/// </summary>
public sealed class SeriesQueries(AppDbContext db, IAppClock clock)
{
    public const int DefaultPageSize = 50;
    public const int MaxPageSize = 500;

    private DateOnly Today => clock.Today;

    // ---------- list ----------

    public async Task<SeriesListResponse> ListAsync(SeriesQuery q, int? page, int? pageSize, CancellationToken ct = default)
    {
        var size = Math.Clamp(pageSize ?? DefaultPageSize, 1, MaxPageSize);
        var pageNo = Math.Max(page ?? 1, 1);
        var rows = await FilteredAsync(q, ct);
        var items = rows.Skip((pageNo - 1) * size).Take(size).Select(ToListItem).ToList();
        return new SeriesListResponse(items, rows.Count, pageNo, size, await KpisAsync(ct));
    }

    public async Task<List<SeriesEntity>> FilteredAsync(SeriesQuery q, CancellationToken ct = default)
    {
        var query = Load();
        query = q.Filter == SeriesFilter.Archived ? query.Where(s => s.IsArchived) : query.Where(s => !s.IsArchived);
        if (q.MachineId is { } machineId) query = query.Where(s => s.Courses.Any(c => c.MachineId == machineId));
        if (!string.IsNullOrWhiteSpace(q.Search))
        {
            var term = q.Search.Trim().Replace("/", "");
            query = query.Where(s => s.Patient.BirthNumber.Contains(term) || s.Patient.LastName.Contains(term)
                                     || s.Patient.FirstName.Contains(term));
        }

        var rows = (await query.ToListAsync(ct)).Where(s => Matches(s, q.Filter, q.CallerUserId)).ToList();
        return Sort(rows, q.Sort);
    }

    public async Task<SeriesKpisDto> KpisAsync(CancellationToken ct = default)
    {
        var active = await Load().Where(s => !s.IsArchived).ToListAsync(ct);
        return new SeriesKpisDto(
            ContouringOverdue: active.Count(IsContouringOverdue),
            WaitingForPlanner: active.Count(IsMissingPlanner),
            StartingWithin3Days: active.Count(IsStartingWithin3Days),
            AwaitingVerification: active.Count(s => s.Steps.Any(x => x.Step == WorkflowStep.Verification && x.Status == StepStatus.Open)));
    }

    public async Task<List<SeriesListItemDto>> ListForPatientAsync(int patientId, CancellationToken ct = default) =>
        Sort(await Load().Where(s => s.PatientId == patientId).ToListAsync(ct), SeriesSort.CreatedAtDesc)
            .Select(ToListItem).ToList();

    /// <summary>Soft-deleted series (admin view), newest deletion first, with who deleted them and why (from the event log).</summary>
    public async Task<List<DeletedSeriesDto>> ListDeletedAsync(CancellationToken ct = default)
    {
        var rows = await db.Series.AsNoTracking().Include(s => s.Patient).Where(s => s.IsDeleted).ToListAsync(ct);
        var ids = rows.Select(s => (int?)s.Id).ToList();
        var deletions = (await db.Events.AsNoTracking()
                .Where(e => e.Type == EventTypes.SeriesDeleted && ids.Contains(e.SeriesId)).ToListAsync(ct))
            .GroupBy(e => e.SeriesId).ToDictionary(g => g.Key!.Value, g => g.OrderByDescending(e => e.OccurredAt).First());
        return rows
            .Select(s => (Series: s, Event: deletions.GetValueOrDefault(s.Id)))
            .OrderByDescending(x => x.Event?.OccurredAt)
            .Select(x => new DeletedSeriesDto(x.Series.Id, x.Series.Code, x.Series.PatientId, x.Series.Patient.BirthNumber,
                x.Series.Patient.LastName, x.Series.Patient.FirstName, x.Series.Patient.IsDeleted,
                x.Event?.OccurredAt, x.Event?.Actor, x.Event?.Reason))
            .ToList();
    }

    // ---------- detail ----------

    public async Task<SeriesDetailDto> GetDetailAsync(int id, CancellationToken ct = default)
    {
        var s = await Load().FirstOrDefaultAsync(x => x.Id == id, ct) ?? throw ErrorCodes.NotFoundError("Série");
        var courseIds = s.Courses.Select(c => c.Id).ToList();
        var issues = await db.DataIssues.AsNoTracking()
            .Where(i => (i.EntityType == "Series" && i.EntityId == id) || (i.EntityType == "Course" && courseIds.Contains(i.EntityId)))
            .OrderBy(i => i.Status).ThenBy(i => i.Id)
            .Select(i => new SeriesDataIssueDto(i.Id, i.EntityType, i.EntityId, i.Rule, i.Detail, i.Status))
            .ToListAsync(ct);

        var courses = s.Courses.OrderBy(c => c.Number).ToList();
        var steps = s.Steps
            .Select(st => (State: st, Def: WorkflowSteps.Get(st.Step)))
            .OrderBy(x => x.Def.Order)
            .ThenBy(x => courses.FindIndex(c => c.Id == x.State.CourseId))
            .Select(x =>
            {
                var course = courses.FirstOrDefault(c => c.Id == x.State.CourseId);
                return new StepDto(x.State.Id, x.State.Step, x.Def.DisplayName, x.Def.ShortCode, x.Def.Order, x.Def.Scope,
                    x.State.CourseId, course is null ? null : CourseCode(s, course), x.State.Status, IsLate(x.State),
                    x.Def.ResponsibleRole, x.Def.IsReportedToAria, x.State.AssigneeUserId, x.State.Assignee?.DisplayName,
                    x.State.DueDate, x.State.CompletedAt, x.State.CompletedBy?.DisplayName, RowVersions.Encode(x.State.RowVersion));
            })
            .ToList();

        return new SeriesDetailDto(s.Id, s.Number, s.Code, s.LegacyCode,
            new PatientSummaryDto(s.Patient.Id, s.Patient.BirthNumber, s.Patient.LastName, s.Patient.FirstName, RowVersions.Encode(s.Patient.RowVersion)),
            s.CtSimulationDate, s.ContouringDate, s.RecordAndVerifyDate, s.StartDate, DaysToStart(s), s.IsArchived, s.Note,
            CurrentState(s)?.Step, Highlights(s), courses.Select(c => ToCourseDto(s, c)).ToList(), steps, issues, RowVersions.Encode(s.RowVersion));
    }

    // ---------- CSV ----------

    /// <summary>Header = the classic table columns, one row per course (series columns repeated); UTF-8 BOM, ';'.</summary>
    public static readonly string[] CsvHeader =
    [
        "RČ", "Příjmení", "Jméno", "Série", "Staženo", "Lékař", "OVS", "Zahájení", "Zakreslení", "Plánuje", "Archiv", "Poznámka",
        "Kurz", "Lokalita", "Technika", "Přístroj", "Naplánováno", "Ověřeno",
    ];

    public static byte[] ToCsv(IEnumerable<SeriesListItemDto> rows)
    {
        var sb = new StringBuilder();
        sb.AppendJoin(';', CsvHeader).Append("\r\n");
        foreach (var r in rows)
        {
            string[] seriesCols =
            [
                r.BirthNumber, r.LastName, r.FirstName, r.Code, r.DataDownloadedByName ?? "", r.PhysicianName ?? "",
                Date(r.RecordAndVerifyDate), Date(r.StartDate), Date(r.ContouringDate), r.PlannerName ?? "",
                YesNo(r.IsArchived), r.Note ?? "",
            ];
            var courses = r.Courses.Count == 0 ? [null] : r.Courses.Cast<CourseDto?>().ToList();
            foreach (var c in courses)
            {
                string[] courseCols = c is null
                    ? ["", "", "", "", "", ""]
                    : [c.Code, c.SiteName ?? "", c.TechniqueName ?? "", c.MachineName ?? "", YesNo(c.IsPlanned), YesNo(c.IsVerified)];
                sb.AppendJoin(';', seriesCols.Concat(courseCols).Select(Escape)).Append("\r\n");
            }
        }
        return [.. Encoding.UTF8.GetPreamble(), .. Encoding.UTF8.GetBytes(sb.ToString())];

        static string Date(DateOnly? d) => d?.ToString("dd.MM.yyyy", CultureInfo.InvariantCulture) ?? "";
        static string YesNo(bool b) => b ? "Ano" : "Ne";
        static string Escape(string v)
        {
            if (v.Length > 0 && "=+-@".Contains(v[0])) v = "'" + v; // no formula injection in Excel
            return v.IndexOfAny([';', '"', '\n', '\r']) >= 0 ? "\"" + v.Replace("\"", "\"\"") + "\"" : v;
        }
    }

    public SeriesListItemDto Map(SeriesEntity s) => ToListItem(s);

    // ---------- rules (CONTRACTS.md § 5) ----------

    private bool Matches(SeriesEntity s, SeriesFilter filter, int? callerUserId) => filter switch
    {
        SeriesFilter.All or SeriesFilter.Archived => true,
        SeriesFilter.Mine => callerUserId is { } uid && s.Steps.Any(x => x.Status == StepStatus.Open && x.AssigneeUserId == uid),
        SeriesFilter.StartingWithin3Days => IsStartingWithin3Days(s),
        SeriesFilter.ReadyForPlanning => StepStatusOf(s, WorkflowStep.Contouring) == StepStatus.Done
                                         && StepStatusOf(s, WorkflowStep.Planning) != StepStatus.Done,
        SeriesFilter.IncompleteRecords => s.ContouringDate is null || IsMissingPlanner(s) || s.Courses.Count == 0,
        SeriesFilter.ContouringOverdue => IsContouringOverdue(s),
        _ => true,
    };

    private bool IsStartingWithin3Days(SeriesEntity s) => s.StartDate is { } d && d >= Today && d <= Today.AddDays(3);

    private bool IsContouringOverdue(SeriesEntity s) =>
        s.ContouringDate is { } d && d < Today && StepStatusOf(s, WorkflowStep.Contouring) is not (StepStatus.Done or null);

    private static bool IsMissingPlanner(SeriesEntity s) =>
        s.ContouringDate is not null && SeriesStep(s, WorkflowStep.Planning)?.AssigneeUserId is null;

    private bool IsLate(WorkflowStepState st) => st.Status == StepStatus.Open && st.DueDate is { } due && due < Today;

    private SeriesHighlightsDto Highlights(SeriesEntity s) =>
        new(s.ContouringDate is null, IsMissingPlanner(s), s.Steps.Any(IsLate));

    private int? DaysToStart(SeriesEntity s) => s.StartDate is { } d ? d.DayNumber - Today.DayNumber : null;

    private static WorkflowStepState? SeriesStep(SeriesEntity s, WorkflowStep step) =>
        s.Steps.FirstOrDefault(x => x.Step == step && x.CourseId == null);

    private static StepStatus? StepStatusOf(SeriesEntity s, WorkflowStep step) => SeriesStep(s, step)?.Status;

    /// <summary>The lowest-order Open step; among parallel ones (Verification per course) prefer an assigned one.</summary>
    private static WorkflowStepState? CurrentState(SeriesEntity s) =>
        s.Steps.Where(x => x.Status == StepStatus.Open)
            .OrderBy(x => WorkflowSteps.Get(x.Step).Order)
            .ThenBy(x => x.AssigneeUserId is null)
            .ThenBy(x => x.Id)
            .FirstOrDefault();

    // ---------- mapping ----------

    private SeriesListItemDto ToListItem(SeriesEntity s)
    {
        var current = CurrentState(s);
        return new SeriesListItemDto(s.Id, s.PatientId, s.Patient.BirthNumber, s.Patient.LastName, s.Patient.FirstName,
            s.Number, s.Code, s.LegacyCode, s.CtSimulationDate, s.ContouringDate, s.RecordAndVerifyDate, s.StartDate,
            DaysToStart(s), s.IsArchived, s.Note,
            PersonOf(SeriesStep(s, WorkflowStep.DataDownload)),
            PersonOf(SeriesStep(s, WorkflowStep.Contouring)),
            PersonOf(SeriesStep(s, WorkflowStep.Planning)),
            current?.Step, current?.AssigneeUserId, current?.Assignee?.DisplayName,
            StepStrip(s),
            s.Courses.OrderBy(c => c.Number).Select(c => ToCourseDto(s, c)).ToList(),
            Highlights(s), s.HasOpenDataIssue || s.Courses.Any(c => c.HasOpenDataIssue), RowVersions.Encode(s.RowVersion));

        static string? PersonOf(WorkflowStepState? st) => (st?.Assignee ?? st?.CompletedBy)?.DisplayName;
    }

    /// <summary>S, K, P, O, V, Z. Course-scoped Verification is aggregated: any Open → Open, any Pending → Pending, …</summary>
    private List<StepSummaryDto> StepStrip(SeriesEntity s) =>
        WorkflowSteps.Definitions.Where(d => d.Step != WorkflowStep.CtSimulation).OrderBy(d => d.Order).Select(def =>
        {
            var states = s.Steps.Where(x => x.Step == def.Step).OrderBy(x => x.Id).ToList();
            var status = states.Count == 0 ? StepStatus.NotApplicable
                : states.Any(x => x.Status == StepStatus.Open) ? StepStatus.Open
                : states.Any(x => x.Status == StepStatus.Pending) ? StepStatus.Pending
                : states.All(x => x.Status == StepStatus.NotApplicable) ? StepStatus.NotApplicable
                : StepStatus.Done;
            var relevant = states.Where(x => x.Status == status).ToList();
            var assigned = relevant.FirstOrDefault(x => x.AssigneeUserId is not null) ?? states.FirstOrDefault(x => x.AssigneeUserId is not null);
            return new StepSummaryDto(def.Step, def.ShortCode, status, states.Any(IsLate),
                relevant.Select(x => x.DueDate).Where(d => d is not null).Min(), assigned?.AssigneeUserId, assigned?.Assignee?.DisplayName);
        }).ToList();

    private static string CourseCode(SeriesEntity s, Course c) => $"C{s.Number}.{c.Number}";

    private static CourseDto ToCourseDto(SeriesEntity s, Course c) => new(c.Id, c.Number, CourseCode(s, c), c.LegacyCode,
        c.SiteId, c.Site?.Name, c.TechniqueId, c.Technique?.Name, c.Technique?.RequiresVerification ?? false,
        c.MachineId, c.Machine?.Name, c.IsPlanned, c.IsVerified, c.IsActive, c.Note, c.HasOpenDataIssue, RowVersions.Encode(c.RowVersion));

    private static List<SeriesEntity> Sort(List<SeriesEntity> rows, SeriesSort sort) => (sort switch
    {
        SeriesSort.StartDateDesc => rows.OrderBy(s => s.StartDate is null).ThenByDescending(s => s.StartDate),
        SeriesSort.ContouringDate => rows.OrderBy(s => s.ContouringDate is null).ThenBy(s => s.ContouringDate),
        SeriesSort.LastName => rows.OrderBy(s => s.Patient.LastName, StringComparer.Create(CultureInfo.GetCultureInfo("cs-CZ"), true))
            .ThenBy(s => s.Patient.FirstName).ThenBy(s => s.Number),
        SeriesSort.CreatedAtDesc => rows.OrderByDescending(s => s.CreatedAt).ThenByDescending(s => s.Id),
        _ => rows.OrderBy(s => s.StartDate is null).ThenBy(s => s.StartDate),
    }).ThenBy(s => s.Id).ToList();

    private IQueryable<SeriesEntity> Load() => db.Series.AsNoTracking().AsSplitQuery()
        .Where(s => !s.IsDeleted)
        .Include(s => s.Patient)
        .Include(s => s.Courses).ThenInclude(c => c.Site)
        .Include(s => s.Courses).ThenInclude(c => c.Technique)
        .Include(s => s.Courses).ThenInclude(c => c.Machine)
        .Include(s => s.Steps).ThenInclude(x => x.Assignee)
        .Include(s => s.Steps).ThenInclude(x => x.CompletedBy);
}
