using System.Data.Common;
using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.EntityFrameworkCore;
using RtCareFlow.App.Data;
using RtCareFlow.App.Domain;
using RtCareFlow.App.Events;

namespace RtCareFlow.App.Legacy;

/// <summary>
/// Loads the pack's T-SQL fill scripts into the `legacy` schema, then transforms them into our tables
/// (mapping: docs/CONTRACTS.md § 1). Rule-breaking rows are migrated as they are, with a DataIssue and
/// HasOpenDataIssue = true. Runs at every startup but imports only once (when no successful run exists).
/// Never logs patient data: only counts and rule names.
/// </summary>
public sealed partial class LegacyImporter(
    AppDbContext db,
    IWorkflowService workflow,
    IConfiguration config,
    IHostEnvironment env,
    TimeProvider time,
    ILogger<LegacyImporter> log) : ILegacyImporter
{
    public const string Actor = "system:migration";

    /// <summary>Default demo users → legacy people (override with Legacy:DemoUsers:&lt;login&gt;).</summary>
    public static readonly IReadOnlyDictionary<string, string> DefaultDemoUserMap = new Dictionary<string, string>
    {
        // The physicist with the most open planning assignments and the physician with the most open contouring.
        ["fyzik"] = "Fyzik:16",
        ["lekar"] = "Lekar:16",
    };

    public async Task ImportIfEmptyAsync(CancellationToken ct = default)
    {
        if (await db.LegacyImportRuns.AnyAsync(r => r.Succeeded, ct) || await db.Series.AnyAsync(s => s.LegacyId != null, ct))
        {
            log.LogInformation("Legacy import: already done, skipping");
            return;
        }

        var folder = LegacyScripts.ResolveFolder(config["Legacy:ScriptsPath"], env.ContentRootPath);
        if (folder is null)
        {
            log.LogWarning("Legacy import skipped: scripts folder not found (Legacy:ScriptsPath = '{Path}')",
                config["Legacy:ScriptsPath"] ?? LegacyScripts.DefaultFolder);
            return;
        }

        var run = new LegacyImportRun { StartedAt = time.GetUtcNow().UtcDateTime };
        db.LegacyImportRuns.Add(run);
        await db.SaveChangesAsync(ct);

        try
        {
            await db.Database.OpenConnectionAsync(ct);
            var batches = await LegacyScripts.LoadAsync(db.Database.GetDbConnection(), folder, ct);
            log.LogInformation("Legacy import: {Batches} script batches loaded into schema '{Schema}'", batches, LegacyScripts.Schema);

            var source = await ReadLegacyAsync(ct);
            await using var tx = await db.Database.BeginTransactionAsync(ct);
            var report = await TransformAsync(run, source, ct);
            // Demo names go in with the import, so a fresh database has no rename events (see DemoNames).
            if (config.GetValue("Legacy:DemoNames", false)) await DemoNames.ApplyAsync(db, time, recordChanges: false, ct);
            run.FinishedAt = time.GetUtcNow().UtcDateTime;
            run.Succeeded = true;
            report = report with { FinishedAt = run.FinishedAt, Succeeded = true };
            run.Report = JsonSerializer.Serialize(report, ReportJson);

            new EventLog(db, new SystemActor(Actor), time).Append(EventTypes.LegacyImported, nameof(LegacyImportRun), run.Id,
                data: new { runId = run.Id, counts = report.Tables.ToDictionary(t => t.Table + "<" + t.LegacyTable, t => t.RowsWritten) });
            await db.SaveChangesAsync(ct);
            await tx.CommitAsync(ct);
            LogReport(report);
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            // SQL errors can quote row values (e.g. a duplicate birth number) – log only the type and error number.
            var sqlNumber = ex is Microsoft.Data.SqlClient.SqlException sql ? sql.Number : (int?)null;
            log.LogError("Legacy import failed: {Type} (SQL error {Number}). The app keeps running without legacy data.",
                ex.GetType().Name, sqlNumber);
            db.ChangeTracker.Clear();
            var failed = await db.LegacyImportRuns.FindAsync([run.Id], ct);
            if (failed is not null)
            {
                failed.FinishedAt = time.GetUtcNow().UtcDateTime;
                failed.Succeeded = false;
                failed.Report = JsonSerializer.Serialize(new { error = ex.GetType().Name, sqlNumber }, ReportJson);
                await db.SaveChangesAsync(ct);
            }
        }
        finally
        {
            await db.Database.CloseConnectionAsync();
        }
    }

    internal static readonly JsonSerializerOptions ReportJson = new(JsonSerializerDefaults.Web);

    // ---------------------------------------------------------------- read the legacy schema

    private sealed record LPerson(int Id, string LastName, string FirstName, DateTime CreatedAt, DateTime? UpdatedAt, bool IsActive);
    private sealed record LLookup(int Id, string Name, string? Note, DateTime CreatedAt, DateTime? UpdatedAt, bool IsActive, int? PlanningDays = null, bool RequiresVerification = false);
    private sealed record LPatient(int Id, string BirthNumber, string LastName, string FirstName, DateTime CreatedAt, DateTime? UpdatedAt);
    private sealed record LSeries(int Id, int PatientId, string Name, int? DownloadPhysicistId, int? ContouringPhysicianId,
        DateOnly? StartDate, DateOnly? ContouringDate, int? PlanningPhysicistId, bool Archived, bool Deleted, string? Note,
        DateTime CreatedAt, DateTime? UpdatedAt)
    {
        public DateOnly? CtSimulationDate { get; init; }
    }
    private sealed record LCourse(int Id, int SeriesId, string Name, int? SiteId, int? TechniqueId, int? MachineId,
        bool Planned, bool Verified, bool Active, DateTime CreatedAt, DateTime? UpdatedAt);

    private sealed record LegacyData(
        List<LPerson> Physicians, List<LPerson> Physicists, List<LLookup> Sites, List<LLookup> Techniques, List<LLookup> Machines,
        List<LPatient> Patients, List<LSeries> Series, List<LCourse> Courses);

    private async Task<LegacyData> ReadLegacyAsync(CancellationToken ct)
    {
        const string s = LegacyScripts.Schema;
        var conn = db.Database.GetDbConnection();
        return new LegacyData(
            await QueryAsync(conn, $"SELECT LekarID, Prijmeni, Jmeno, VytvorenoDatumCas, ZmenenoDatumCas, Aktivni FROM {s}.Lekar", Person, ct),
            await QueryAsync(conn, $"SELECT FyzikID, Prijmeni, Jmeno, VytvorenoDatumCas, ZmenenoDatumCas, Aktivni FROM {s}.Fyzik", Person, ct),
            await QueryAsync(conn, $"SELECT LokalitaID, Nazev, Poznamka, VytvorenoDatumCas, ZmenenoDatumCas, Aktivni FROM {s}.Lokalita", r => Lookup(r), ct),
            await QueryAsync(conn, $"SELECT TechnikaID, Nazev, Poznamka, VytvorenoDatumCas, ZmenenoDatumCas, Aktivni, PocetDnuPlanovani, VyzadujeOvereni FROM {s}.Technika",
                r => Lookup(r) with { PlanningDays = r.IsDBNull(6) ? null : r.GetInt32(6), RequiresVerification = r.GetBoolean(7) }, ct),
            await QueryAsync(conn, $"SELECT UrychlovacID, Nazev, Poznamka, VytvorenoDatumCas, ZmenenoDatumCas, Aktivni FROM {s}.Urychlovac", r => Lookup(r), ct),
            await QueryAsync(conn, $"SELECT PacientID, RodneCislo, Prijmeni, Jmeno, VytvorenoDatumCas, ZmenenoDatumCas FROM {s}.Pacient",
                r => new LPatient(r.GetInt32(0), r.GetString(1).Trim(), r.GetString(2).Trim(), r.GetString(3).Trim(), r.GetDateTime(4), NullableDate(r, 5)), ct),
            await QueryAsync(conn,
                $"""
                 SELECT SerieID, PacientID, Nazev, FyzikStazeniID, LekarKonturaceID, ZahajeniDatum, ZakresleniDatum, FyzikPlanovaniID,
                        Archivovano, Odstraneno, Poznamka, VytvorenoDatumCas, ZmenenoDatumCas
                 FROM {s}.Serie ORDER BY SerieID
                 """,
                r => new LSeries(r.GetInt32(0), r.GetInt32(1), r.GetString(2), NullableInt(r, 3), NullableInt(r, 4),
                    NullableDateOnly(r, 5), NullableDateOnly(r, 6), NullableInt(r, 7), r.GetBoolean(8), r.GetBoolean(9),
                    r.IsDBNull(10) ? null : r.GetString(10), r.GetDateTime(11), NullableDate(r, 12)), ct),
            await QueryAsync(conn,
                $"""
                 SELECT KurzID, SerieID, Nazev, LokalitaID, TechnikaID, UrychlovacID, Naplanovano, Overeno, Aktivni, VytvorenoDatumCas, ZmenenoDatumCas
                 FROM {s}.Kurz ORDER BY KurzID
                 """,
                r => new LCourse(r.GetInt32(0), r.GetInt32(1), r.GetString(2), NullableInt(r, 3), NullableInt(r, 4), NullableInt(r, 5),
                    r.GetBoolean(6), r.GetBoolean(7), r.GetBoolean(8), r.GetDateTime(9), NullableDate(r, 10)), ct));

        static LPerson Person(DbDataReader r) =>
            new(r.GetInt32(0), r.GetString(1).Trim(), r.GetString(2).Trim(), r.GetDateTime(3), NullableDate(r, 4), r.GetBoolean(5));
        static LLookup Lookup(DbDataReader r) =>
            new(r.GetInt32(0), r.GetString(1).Trim(), r.IsDBNull(2) ? null : r.GetString(2), r.GetDateTime(3), NullableDate(r, 4), r.GetBoolean(5));
    }

    private static int? NullableInt(DbDataReader r, int i) => r.IsDBNull(i) ? null : r.GetInt32(i);
    private static DateTime? NullableDate(DbDataReader r, int i) => r.IsDBNull(i) ? null : r.GetDateTime(i);
    private static DateOnly? NullableDateOnly(DbDataReader r, int i) => r.IsDBNull(i) ? null : DateOnly.FromDateTime(r.GetDateTime(i));

    private static async Task<List<T>> QueryAsync<T>(DbConnection conn, string sql, Func<DbDataReader, T> map, CancellationToken ct)
    {
        await using var cmd = conn.CreateCommand();
        cmd.CommandText = sql;
        cmd.Transaction = null;
        await using var reader = await cmd.ExecuteReaderAsync(ct);
        var list = new List<T>();
        while (await reader.ReadAsync(ct)) list.Add(map(reader));
        return list;
    }

    // ---------------------------------------------------------------- transform

    private sealed record PendingIssue(object Entity, string Rule, string Detail);

    private async Task<MigrationReportDto> TransformAsync(LegacyImportRun run, LegacyData src, CancellationToken ct, MirrorChanges? mirror = null)
    {
        var now = time.GetUtcNow().UtcDateTime;
        var issues = new List<PendingIssue>();
        var existing = mirror?.Existing;

        // Users: Lekar + Fyzik → Users without login; the demo logins take over their mapped legacy person.
        var roles = await db.Roles.ToDictionaryAsync(r => r.Name, ct);
        var demoByLegacyKey = new Dictionary<string, User>();
        // Only when the demo accounts exist (Seed:DemoUsers): a real deployment's Access clinicians stay people without a login.
        foreach (var (login, defaultKey) in DataModule.DemoUsersEnabled(env, config) ? DefaultDemoUserMap : new Dictionary<string, string>())
        {
            var legacyKey = config[$"Legacy:DemoUsers:{login}"] is { Length: > 0 } configured ? configured : defaultKey;
            var demo = await db.Users.FirstOrDefaultAsync(u => u.UserName == login, ct);
            if (demo is not null) demoByLegacyKey[legacyKey] = demo;
        }

        var physicians = src.Physicians.ToDictionary(p => p.Id, p => MapPerson(p, "Lekar", "DR", roles[RoleCodes.Physician]));
        var physicists = src.Physicists.ToDictionary(p => p.Id, p => MapPerson(p, "Fyzik", "PH", roles[RoleCodes.MedicalPhysicist]));

        User MapPerson(LPerson p, string table, string externalPrefix, Role role)
        {
            var key = $"{table}:{p.Id}";
            if (existing?.Users.GetValueOrDefault(key) is { } saved) return saved;
            var user = demoByLegacyKey.GetValueOrDefault(key);
            if (user is null)
            {
                user = new User
                {
                    RoleId = role.Id,
                    SecurityStamp = Guid.NewGuid().ToString(),
                    ConcurrencyStamp = Guid.NewGuid().ToString(),
                    CreatedAt = p.CreatedAt,
                };
                db.Users.Add(user);
            }
            else
            {
                user.UpdatedAt = now;
            }
            user.FirstName = p.FirstName;
            user.LastName = p.LastName;
            user.IsActive = p.IsActive;
            user.LegacyKey = key;
            user.ExternalId = $"{externalPrefix}{p.Id:000}";
            return user;
        }

        // Lookups.
        var sites = src.Sites.ToDictionary(x => x.Id, x => existing?.Sites.GetValueOrDefault(x.Id) ?? Add(new Site { Name = x.Name, Note = x.Note, IsActive = x.IsActive, CreatedAt = x.CreatedAt, UpdatedAt = x.UpdatedAt, LegacyId = x.Id }));
        var techniques = src.Techniques.ToDictionary(x => x.Id, x => existing?.Techniques.GetValueOrDefault(x.Id) ?? Add(new Technique
        {
            Name = x.Name, Note = x.Note, IsActive = x.IsActive, CreatedAt = x.CreatedAt, UpdatedAt = x.UpdatedAt, LegacyId = x.Id,
            PlanningDays = x.PlanningDays, RequiresVerification = x.RequiresVerification,
        }));
        var machines = src.Machines.ToDictionary(x => x.Id, x => existing?.Machines.GetValueOrDefault(x.Id) ?? Add(new Machine
        {
            Name = x.Name, Note = x.Note, IsActive = x.IsActive, CreatedAt = x.CreatedAt, UpdatedAt = x.UpdatedAt, LegacyId = x.Id,
            ExternalId = MachineExternalIds.ByLegacyId.GetValueOrDefault(x.Id), // ARIA id (the pack seeds none)
        }));

        // Patients.
        var patients = src.Patients.ToDictionary(x => x.Id, x =>
        {
            var patient = existing?.Patients.GetValueOrDefault(x.Id)
                ?? Add(new Patient { CreatedAt = x.CreatedAt, LegacyId = x.Id });
            patient.BirthNumber = x.BirthNumber;
            patient.LastName = x.LastName;
            patient.FirstName = x.FirstName;
            patient.IsDeleted = false;
            if (mirror is null) patient.UpdatedAt = x.UpdatedAt;
            return patient;
        });

        // Series: Nazev "C2" → Number 2 + LegacyCode.
        var series = new Dictionary<int, Series>();
        foreach (var group in src.Series.GroupBy(s => s.PatientId))
        {
            var used = new HashSet<int>();
            var parsedNumbers = group.Select(s => ParseSeriesCode(s.Name)).Where(n => n is not null).Select(n => n!.Value).DefaultIfEmpty(0).Max();
            var nextFree = parsedNumbers + 1;
            foreach (var l in group.OrderBy(s => s.Id))
            {
                var entity = existing?.Series.GetValueOrDefault(l.Id)
                    ?? Add(new Series { CreatedAt = l.CreatedAt, LegacyId = l.Id });
                entity.Patient = patients[l.PatientId];
                entity.LegacyCode = l.Name;
                entity.ContouringDate = l.ContouringDate;
                entity.CtSimulationDate = l.CtSimulationDate;
                entity.StartDate = l.StartDate;
                entity.IsArchived = l.Archived;
                entity.IsDeleted = l.Deleted;
                entity.Note = l.Note;
                if (mirror is null) entity.UpdatedAt = l.UpdatedAt;
                if (ParseSeriesCode(l.Name) is { } number)
                {
                    entity.Number = number;
                    if (!used.Add(number))
                    {
                        entity.HasOpenDataIssue = true;
                        issues.Add(new(entity, DataIssueRules.DuplicateSeriesNumber,
                            $"Série {l.Name} je u pacienta vícekrát (Access SerieID {l.Id})."));
                    }
                }
                else
                {
                    entity.Number = nextFree++;
                    entity.HasOpenDataIssue = true;
                    issues.Add(new(entity, DataIssueRules.UnparsableCode,
                        $"Název série \"{l.Name}\" neodpovídá tvaru C{{n}}; dočasně přiděleno číslo {entity.Number} (Access SerieID {l.Id})."));
                }
                series[l.Id] = entity;
            }
        }

        // Courses: Nazev "C1.2" → Number 2 (+ check that "C1" matches the series).
        var courses = new Dictionary<int, Course>();
        foreach (var group in src.Courses.GroupBy(c => c.SeriesId))
        {
            var parent = series[group.Key];
            var used = new HashSet<int>();
            var nextFree = group.Select(c => ParseCourseCode(c.Name)?.Course ?? 0).DefaultIfEmpty(0).Max() + 1;
            foreach (var l in group.OrderBy(c => c.Id))
            {
                var entity = existing?.Courses.GetValueOrDefault(l.Id)
                    ?? Add(new Course { CreatedAt = l.CreatedAt, LegacyId = l.Id });
                entity.Series = parent;
                entity.LegacyCode = l.Name;
                entity.IsPlanned = l.Planned;
                entity.IsVerified = l.Verified;
                entity.IsActive = l.Active;
                if (mirror is null) entity.UpdatedAt = l.UpdatedAt;
                if (!parent.Courses.Contains(entity)) parent.Courses.Add(entity);
                courses[l.Id] = entity;
                entity.Site = Ref(sites, l.SiteId, "LokalitaID", l, entity);
                entity.Technique = Ref(techniques, l.TechniqueId, "TechnikaID", l, entity);
                entity.Machine = Ref(machines, l.MachineId, "UrychlovacID", l, entity);

                if (ParseCourseCode(l.Name) is { } code)
                {
                    entity.Number = code.Course;
                    if (code.Series != parent.Number)
                    {
                        entity.HasOpenDataIssue = true;
                        issues.Add(new(entity, DataIssueRules.CourseSeriesMismatch,
                            $"Kurz {l.Name} je zařazen pod sérií {parent.LegacyCode}; číslo kurzu převzato jako {code.Course} (Access KurzID {l.Id})."));
                    }
                    if (!used.Add(code.Course))
                    {
                        entity.HasOpenDataIssue = true;
                        issues.Add(new(entity, DataIssueRules.DuplicateCourseNumber,
                            $"Kurz {l.Name} je v sérii {parent.LegacyCode} vícekrát (Access KurzID {l.Id})."));
                    }
                }
                else
                {
                    entity.Number = nextFree++;
                    entity.HasOpenDataIssue = true;
                    issues.Add(new(entity, DataIssueRules.UnparsableCode,
                        $"Název kurzu \"{l.Name}\" neodpovídá tvaru C{{s}}.{{k}}; dočasně přiděleno číslo {entity.Number} (Access KurzID {l.Id})."));
                }
            }
        }

        T? Ref<T>(Dictionary<int, T> map, int? id, string column, LCourse l, Course entity) where T : class
        {
            if (id is null) return null;
            if (map.TryGetValue(id.Value, out var found)) return found;
            issues.Add(new(entity, DataIssueRules.MissingReference,
                $"Kurz {l.Name}: {column} {id} v číselníku neexistuje, odkaz vynechán (Access KurzID {l.Id})."));
            return null;
        }

        // Step states from the assignee columns (the scripts fill *DatumCas with SYSDATETIME() even when nobody is
        // assigned, so only the assignee columns count). CompletedAt stays null: Access never stored real times.
        db.ChangeTracker.DetectChanges(); // Fix up relationship changes before deriving the workflow.
        var stepStates = 0;
        foreach (var l in src.Series)
        {
            var s = series[l.Id];
            var download = PersonRef(physicists, l.DownloadPhysicistId, "FyzikStazeniID", l, s);
            var physician = PersonRef(physicians, l.ContouringPhysicianId, "LekarKonturaceID", l, s);
            var planner = PersonRef(physicists, l.PlanningPhysicistId, "FyzikPlanovaniID", l, s);
            var activeCourses = s.Courses.Where(c => c.IsActive).ToList();
            var planned = activeCourses.Count > 0 && activeCourses.All(c => c.IsPlanned);
            var anyPlanned = activeCourses.Any(c => c.IsPlanned);

            foreach (var def in WorkflowSteps.Definitions.Where(d => d.Scope == StepScope.Series))
            {
                var state = s.Steps.SingleOrDefault(x => x.Step == def.Step) ?? new WorkflowStepState { Step = def.Step };
                state.Status = StepStatus.Pending;
                state.Assignee = null;
                state.CompletedBy = null;
                state.CompletedAt = null;
                switch (def.Step)
                {
                    case WorkflowStep.CtSimulation:
                        // The series exists in Access, so the CT simulation happened.
                        state.Status = StepStatus.Done;
                        break;
                    case WorkflowStep.DataDownload:
                        // "Staženo" names who downloaded the data → done.
                        state.Assignee = download;
                        if (download is not null) Complete(state, download);
                        break;
                    case WorkflowStep.Contouring:
                        // "Lékař" is the contouring physician. Access assigns the planner ("Plánuje") once contouring
                        // is done, so a planner or a planned course is the evidence that contouring is finished.
                        state.Assignee = physician;
                        if (physician is not null && (planner is not null || anyPlanned)) Complete(state, physician);
                        break;
                    case WorkflowStep.Planning:
                        state.Assignee = planner;
                        if (planner is not null && planned) Complete(state, planner);
                        break;
                    case WorkflowStep.RecordAndVerify:
                    case WorkflowStep.Start:
                        // An archived, fully planned series went into R&V and started.
                        if (l.Archived && planned) state.Status = StepStatus.Done;
                        break;
                }
                if (!s.Steps.Contains(state)) s.Steps.Add(state);
            }
            foreach (var course in mirror is null ? s.Courses : activeCourses)
            {
                var verification = s.Steps.SingleOrDefault(x => x.Step == WorkflowStep.Verification && x.Course == course)
                    ?? new WorkflowStepState { Step = WorkflowStep.Verification, Course = course };
                verification.Status = course.IsVerified ? StepStatus.Done : StepStatus.Pending;
                if (mirror is not null)
                {
                    verification.Assignee = null;
                    verification.CompletedBy = null;
                    verification.CompletedAt = null;
                }
                if (!s.Steps.Contains(verification)) s.Steps.Add(verification);
            }
            if (mirror is not null)
            {
                foreach (var state in s.Steps.Where(x => x.Course is { } course && (!course.IsActive || course.Series != s)).ToList())
                {
                    s.Steps.Remove(state);
                    db.Remove(state);
                }
            }
            workflow.Recalculate(s);
            stepStates += s.Steps.Count;
        }

        User? PersonRef(Dictionary<int, User> map, int? id, string column, LSeries l, Series s)
        {
            if (id is null) return null;
            if (map.TryGetValue(id.Value, out var user)) return user;
            issues.Add(new(s, DataIssueRules.MissingReference, $"Série {l.Name}: {column} {id} neexistuje, přiřazení vynecháno (Access SerieID {l.Id})."));
            return null;
        }

        if (mirror is not null) mirror.CaptureChanges(db, now);
        await db.SaveChangesAsync(ct);

        // Data issues + one SeriesCreated event per migrated series (so the history is not empty).
        var events = new EventLog(db, new SystemActor(Actor), time);
        var openIssues = mirror is null ? null : (await db.DataIssues.AsNoTracking()
            .Where(i => i.Status == DataIssueStatus.Open).ToListAsync(ct))
            .Select(i => (i.EntityType, i.EntityId, i.Rule, i.Detail)).ToHashSet();
        foreach (var issue in issues)
        {
            var (entityType, entityId) = issue.Entity switch
            {
                Series s => (nameof(Series), s.Id),
                Course c => (nameof(Course), c.Id),
                _ => ("Unknown", 0),
            };
            if (openIssues is not null && !openIssues.Add((entityType, entityId, issue.Rule, issue.Detail))) continue;
            db.DataIssues.Add(new DataIssue
            {
                EntityType = entityType, EntityId = entityId, Rule = issue.Rule, Detail = issue.Detail,
                Status = DataIssueStatus.Open, CreatedAt = now,
            });
        }
        foreach (var s in mirror is null ? series.Values.AsEnumerable() : [])
        {
            events.Append(EventTypes.SeriesCreated, nameof(Series), s.Id, s.Id, s.PatientId,
                data: new { s.Number, s.CtSimulationDate, s.ContouringDate, s.StartDate, legacyCode = s.LegacyCode, source = "legacy" });
        }
        mirror?.AppendEvents(events);
        await db.SaveChangesAsync(ct);

        // Report.
        var tables = new List<MigrationTableCountDto>
        {
            new("Lekar", "Users", src.Physicians.Count, physicians.Count),
            new("Fyzik", "Users", src.Physicists.Count, physicists.Count),
            new("Lokalita", "Sites", src.Sites.Count, sites.Count),
            new("Technika", "Techniques", src.Techniques.Count, techniques.Count),
            new("Urychlovac", "Machines", src.Machines.Count, machines.Count),
            new("Pacient", "Patients", src.Patients.Count, patients.Count),
            new("Serie", "Series", src.Series.Count, series.Count),
            new("Kurz", "Courses", src.Courses.Count, courses.Count),
            new("Serie + Kurz", "WorkflowStepStates", src.Series.Count + src.Courses.Count, stepStates),
        };
        var issuesByRule = DataIssueRuleInfo.All
            .Select(r => new MigrationRuleCountDto(r.Rule, r.DisplayName, issues.Count(i => i.Rule == r.Rule)))
            .ToList();
        var observations = new List<MigrationRuleCountDto>
        {
            new(Observations.SeriesStartingAboveOne, Observations.DisplayName(Observations.SeriesStartingAboveOne),
                series.Values.Count(s => s.Number > 1 && !series.Values.Any(o => o.PatientId == s.PatientId && o.Number == 1))),
            new(Observations.SeriesWithoutCourse, Observations.DisplayName(Observations.SeriesWithoutCourse),
                series.Values.Count(s => s.Courses.Count == 0)),
            new(Observations.StartDateWithoutContouringDate, Observations.DisplayName(Observations.StartDateWithoutContouringDate),
                series.Values.Count(s => s.StartDate is not null && s.ContouringDate is null)),
        };
        return new MigrationReportDto(run.Id, run.StartedAt, null, false, tables, issuesByRule, observations);

        T Add<T>(T entity) where T : class
        {
            db.Add(entity);
            return entity;
        }

        void Complete(WorkflowStepState state, User by)
        {
            state.Status = StepStatus.Done;
            state.CompletedBy = by;
        }
    }

    private void LogReport(MigrationReportDto report)
    {
        foreach (var t in report.Tables)
            log.LogInformation("Legacy import: {Legacy} → {Table}: read {Read}, written {Written}", t.LegacyTable, t.Table, t.RowsRead, t.RowsWritten);
        foreach (var r in report.IssuesByRule)
            log.LogInformation("Legacy import: data issue {Rule}: {Count}", r.Rule, r.Count);
        foreach (var r in report.Observations)
            log.LogInformation("Legacy import: observation {Rule}: {Count}", r.Rule, r.Count);
    }

    // ---------------------------------------------------------------- codes

    /// <summary>"C2" → 2; anything else → null.</summary>
    public static int? ParseSeriesCode(string? code) =>
        code is not null && SeriesCode().Match(code) is { Success: true } m ? int.Parse(m.Groups[1].Value) : null;

    /// <summary>"C1.2" → (1, 2); anything else → null.</summary>
    public static (int Series, int Course)? ParseCourseCode(string? code) =>
        code is not null && CourseCode().Match(code) is { Success: true } m
            ? (int.Parse(m.Groups[1].Value), int.Parse(m.Groups[2].Value))
            : null;

    [GeneratedRegex(@"^\s*C\s*0*([1-9]\d{0,5})\s*$", RegexOptions.IgnoreCase)]
    private static partial Regex SeriesCode();

    [GeneratedRegex(@"^\s*C\s*0*([1-9]\d{0,5})\s*\.\s*0*([1-9]\d{0,5})\s*$", RegexOptions.IgnoreCase)]
    private static partial Regex CourseCode();
}
