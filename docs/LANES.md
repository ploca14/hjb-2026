# Lanes

> Hackathon-time plan. All four lanes are merged; it stays as the map of which folder belongs to which area. Later work (production
> hardening, soft delete, edit-conflict protection, local AI) is described in [PROGRESS.md](PROGRESS.md).

Four people, four lanes, one contract (`docs/CONTRACTS.md`). Each lane edits only its own folders.
The shared exception is `Program.cs`, which already calls every lane's `Add…()`/`Map…()`.

Merge order into `main`: A → B → D → C. Conflicts resolve in favour of `CONTRACTS.md`.

---

## Lane A – Data and migration

**Owner:** _TBD_

**Folders:** `src/RtCareFlow.App/Data/`, `Domain/`, `Events/`, `Legacy/`; tests in `tests/RtCareFlow.Tests/Data*`, `Domain*`, `Legacy*`.

**Consumes:** the pack's `2. migrace do mssql/` fill scripts (+ `3.`, `4.` for the user merge and the new columns), `Auth/Permissions.cs` (seed roles).

**Provides:** entities + `AppDbContext` + migrations; `IWorkflowService` (numbering, R&V date, statuses, due dates); `IWorkingCalendar`; `IEventLog` + history queries; `ILegacyImporter`; data issues + migration report endpoints; demo users mapped to legacy people.

**v1 scope**
- Finalise entities and EF configurations (rename nothing that is in `CONTRACTS.md` without a change request).
- Domain rules: numbering default/override, R&V date with Czech holidays, highlight rules (no contouring date; contouring date but no planner), step statuses and due dates.
- `IEventLog` + an `IHistoryQueries` (or similar) the series history endpoint can use.
- Legacy import: run the pack's T-SQL fill scripts (`Naplneni ciselniku/pacientu/sérií/kurzu.txt`, path from `Legacy:ScriptsPath`) into a `legacy` schema (create the legacy tables from `Návrh databáze.txt` there, then run the inserts with `dbo.` → `legacy.`), then transform into our tables: Lekar/Fyzik → `Users` (no login, `LegacyKey`), lookups, patients, series (`Nazev` → `Number` + `LegacyCode`), courses, step states from the assignee/date columns.
- `DataIssue` for each rule-breaking row (duplicate course number, course/series mismatch, …) and `HasOpenDataIssue`.
- Report rows read/written and issues by rule: console log + `LegacyImportRun` + `GET /api/admin/migration-report`; `GET /api/data-issues`, `POST /api/data-issues/{id}/resolve`.
- Seed: map `fyzik`/`lekar` to a legacy physicist/physician (the demo user *is* that person), step definitions.
- Choose and document a good `App:Today` for the demo (series around "today" so the filters show data).

**Done when:** a fresh `docker compose up` loads all 116 series and 96 courses with the expected data issues, and tests cover numbering, the R&V date and the import counts.

**Next iterations:** real `.accdb` reader as an alternative source; re-runnable import with diff; data-issue fix-up actions (renumber, merge); time-between-steps statistics from the event log; SQL views for the Access filters.

### Status after v1 (merged)

- **Done:** legacy import from the pack's T-SQL scripts (116 series, 96 courses, 70 legacy people, all lookups; 792 step states), 5 data issues (4 × DuplicateCourseNumber, 1 × CourseSeriesMismatch) + observations, migration report + data-issue endpoints, history queries with Czech summaries, demo users take over legacy people (`fyzik` = Fyzik:16 `PH016`, `lekar` = Lekar:16 `DR016`), `App:Today` = 2026-09-11, 34 tests.
- **Stubbed / limits:** migrated steps have no completion times (the pack scripts stamp every time with the import time); resolving a duplicate that still collides returns 409 – there is no renumber/merge action yet.
- **Known bugs:** none open.
- **Next five tasks:** (1) renumber/merge actions so the 4 duplicate issues can really be resolved; (2) import legacy users from pack folders 3 + 4 instead of Lekar/Fyzik directly; (3) re-runnable import with a diff + admin "re-import" button; (4) time-between-steps statistics from the event log; (5) SQL views for the Access filters (lane B currently filters step-based chips in memory).

---

## Lane B – API and auth

**Owner:** _TBD_

**Folders:** `src/RtCareFlow.App/Auth/`, `Features/`; tests in `tests/RtCareFlow.Tests/Api*`.

**Consumes:** entities, `IWorkflowService`, `IEventLog` (A); `IWorkflowNotifier` (D – a no-op until D merges).

**Provides:** every REST endpoint in `CONTRACTS.md` § 5 except intake/outbox/dashboard/data issues; permission policies; `ICurrentActor`; the OpenAPI document.

**v1 scope**
- Auth: Identity + cookie (`/api/auth/login|logout|me`, preferences) – basic version exists; permission policies exist. Role and user management endpoints. An `ILoginProvider` interface with an LDAP implementation stub behind `Auth:Ldap:Enabled=false`.
- Patients, series list (filters, sort, paging, KPIs, highlights), series detail (steps, courses, data issues), history, courses, archive, lookups, statistics, CSV export (classic table columns, `;`, UTF-8 BOM).
- Step assign/complete: role checks per `CONTRACTS.md` § 2, an event per change, `IWorkflowNotifier` calls, `nextAssigneeUserId` hand-over.
- `DomainException` → problem details (400/409); OpenAPI examples for the main endpoints; Scalar at `/api/docs`.

**Done when:** every endpoint returns real data, 403 without the permission, and an event row for every change. Integration tests cover each endpoint's happy and forbidden paths.

**Next iterations:** LDAP/AD login for real (AD groups → roles); Widget MCP + App MCP (official C# MCP SDK, Streamable HTTP); read-only FHIR R4 `Patient`, `EpisodeOfCare`, `Task`; per-user saved filters; ETags / optimistic concurrency.

### Status after v1 (merged)

- **Done:** login/logout/me/preferences, users + roles + permissions with events, every Features endpoint (series list with filters/KPIs/highlights/paging, CSV export, detail, update, archive, history, courses, steps assign/complete with role rules and hand-over, lookups, statistics), data-protection keys in `/data/keys`, OpenAPI with examples, Scalar at `/api/docs`, 24 integration tests.
- **Stubbed:** LDAP provider (`Auth:Ldap:Enabled=false`; enabling it logs a warning and falls back to local accounts).
- **Known bugs / limits:** step-based filters run in memory (fine for ~100 series); unassigning an ARIA-reported step sends nothing to ARIA (contract only covers set/change).
- **Next five tasks:** (1) real LDAP bind with AD groups → roles; (2) add the step-state id to `StepSummaryDto` (lane C's CR – saves a request per Kanban drop); (3) a `WaitingForPlanner` filter to match the KPI tile; (4) ETags / optimistic concurrency on series and course updates; (5) Widget MCP + App MCP and read-only FHIR (`Patient`, `EpisodeOfCare`, `Task`).

---

## Lane C – Frontend

**Owner:** _TBD_

**Folders:** `web/` (except `web/openapi.json` and `web/src/api/`, which are generated).

**Consumes:** the generated client (`npm run gen:api`), `GET /api/auth/me` permissions for the menu.

**Provides:** all screens (Czech, MOÚ look) from the orchestration prompt § 5.

**v1 scope**
- App shell (exists: login, side menu by permission, current user + role) – polish it.
- Screens: Přehled sérií (KPI tiles, filter chips, rows with step strip, dates, assignee, orange overdue), Detail série (steps with assignee select + "Hotovo", courses, dates panel with editable start date, history, ARIA/e-mail log, notification bell in the shell), Import (proposal labels, confirm/reject, batch history with retry), Klasická tabulka (read-only, Access columns, nested courses, toolbar filters, highlights, "Export do Excelu", row click → detail, view switch remembered via `PUT /api/auth/me/preferences`), Kanban (columns per step, drag = complete current step, refused when role doesn't fit), Provoz LU1–LU5 (machines × days, metric toggle), Správa rolí a uživatelů, Datové chyby (resolve), Odchozí zprávy (outbox).
- Mock with MSW until lane B/D endpoints are merged; remove mocks after.

**Done when:** every screen is reachable from the menu, works with real data after the merge, and works at 1280 px and at phone width. Screenshots in the lane report.

**Next iterations:** voice agent (ui-sdk, Web Speech API cs-CZ, push-to-talk, confirm before save); widget dashboard builder (Widget MCP); keyboard shortcuts in the classic table; dark mode; accessibility pass.

### Status after v1 (merged, MSW mocks removed)

- **Done:** all screens on real data – Přehled (KPIs, chips, step strip, overdue), Detail (assign with role-filtered selects, Hotovo + hand-over, dates with derived R&V, courses, history, ARIA/e-mail log), Klasická tabulka (Access columns, nested courses, highlights, Excel export), view switch remembered per user, Kanban (drag = complete, refused for wrong role / skipping), Import, Provoz LU1–LU5, Uživatelé, Role a oprávnění, Datové chyby, Odchozí zprávy; 390 px without page-level horizontal scroll.
- **Stubbed:** nothing; mocks are deleted.
- **Known bugs / limits:** no form to create a patient + series by hand (API exists – customer success criterion 3 is shown via CT import only); Kanban columns scroll sideways at 1280 px; no drag on touch (buttons instead).
- **Next five tasks:** (1) "Nový pacient + série" form (`POST /api/patients`, `POST /api/patients/{id}/series`); (2) Kanban fits 1280 px + touch drag; (3) sortable columns + keyboard navigation in the classic table; (4) statistics screen (`GET /api/statistics`) – the Access app had it; (5) voice agent (ui-sdk, Web Speech cs-CZ).

---

## Lane D – Integrations

**Owner:** _TBD_

**Folders:** `src/RtCareFlow.App/Intake/`, `Integrations/` (incl. `Aria/`, `Email/`), `Dashboard/`, `src/RtCareFlow.FakeAria/`, `docs/DEPLOYMENT.md`; tests in `tests/RtCareFlow.Tests/Intake*`, `Integrations*`, `Dashboard*`.

**Consumes:** `IWorkflowService` (series/course creation on intake confirm), `IEventLog`, entities (A); pack folders `5.`, `6.`, `7.`.

**Provides:** `IWorkflowNotifier` implementation; intake, outbox, integration-log, deadline-job and dashboard endpoints; fake ARIA; `DEPLOYMENT.md`.

**v1 scope**
- CT intake API (`X-Api-Key`, idempotent, 400 problem details, 202 + intake id), CSV folder watcher (`Intake:Folder`, archive processed, keep failed for retry), confirm/reject with the create/attach/duplicate rules, intake history.
- ARIA: `IAriaGateway` with the real HTTP implementation (ARIA Access JSON: `__type`, `{"Value":…}`, `ApiKey` + Basic auth), outbox sender with retries/backoff, physicist assignments as batch CSV into `Aria:BatchFolder`.
- `RtCareFlow.FakeAria`: the four requests from the XSD, validation and error texts from the reference guide, in-memory state, 200–800 ms latency, fail mode, live console at `/`, seeded from the pack.
- Hand-over + missed deadline (daily job + manual trigger) as e-mail via SMTP to Mailpit and/or in-app notifications (bell in the app shell), per the user's channel choice; missed deadlines are e-mailed as one daily summary per user.
- LU dashboard from `PatientActivity.csv` + `ActivityNameENU.csv` (machines LU1–LU5, days today ±2).
- `docs/DEPLOYMENT.md`.

**Done when:** a curl intake call shows up in the Import screen; confirming it creates a series; assigning contouring shows the request in the fake ARIA console within seconds; the e-mail shows in Mailpit and the hand-over in the assignee's notification bell; fail mode shows retries in the outbox.

**Next iterations:** read courses/plans from ARIA (`GetPatientCoursesAndPlanSetupsRequest`) to cut manual entry; OAuth client credentials for intake; HL7/FHIR intake; machine appointments from ARIA for the dashboard instead of the CSV.

### Status after v1 (merged)

- **Done:** CT intake API (API key, idempotent, 400/202), CSV folder watcher (processed/failed, batches, retry), confirm/reject with create/attach/skip rules; `IWorkflowNotifier` → outbox → ARIA REST (physicians) / batch CSV (physicists) / SMTP, retries with backoff, outbox + integration-log endpoints, deadline job (07:00 + manual); fake ARIA (4 requests, guide error texts, ApiKey + Basic, latency, fail mode, live console, pack seed); LU dashboard; `DEPLOYMENT.md`; 23 tests.
- **Stubbed:** fake ARIA auto-registers unknown doctor/patient ids (config switch).
- **Known bugs / limits:** the dashboard centres on the latest CSV date (4. 12. 2026) because `App:Today` (11. 9.) has no activity data – two different "todays" in the demo; outbox retry writes no event; `attempts` stays 0 for messages that succeed first time; the Dead → retry path is untested live.
- **Next five tasks:** (1) one consistent demo date for the dashboard; (2) read courses/plans from ARIA (`GetPatientCoursesAndPlanSetupsRequest`) to cut manual entry; (3) dashboard from `GetMachineAppointmentsRequest` instead of the CSV; (4) OAuth client credentials for intake; (5) an event type for outbox retries (contract change).
