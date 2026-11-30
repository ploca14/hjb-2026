# RT-CareFlow v1 – contracts

The single source of truth for everything shared between lanes. **Frozen**: a lane that needs a change
stops and sends a change request to the orchestrator; it does not work around a contract.

The code is the precise form of each contract, and this document is the map:

| Contract | Code (source of truth for exact shapes) |
| --- | --- |
| Entities, columns, indexes | `src/RtCareFlow.App/Domain/Entities.cs`, `Domain/Enums.cs`, `Data/EntityConfigurations.cs`, `Data/Migrations/` |
| Workflow steps | `Domain/WorkflowSteps.cs` (seeded into `WorkflowStepDefinitions`) |
| Domain services | `Domain/WorkflowService.cs` (`IWorkflowService`, `IAppClock`, `DomainException`), `Domain/WorkingCalendar.cs` |
| Event log | `Events/EventLog.cs` (`IEventLog`, `EventTypes`, `ICurrentActor`) |
| Permissions + seed roles | `Auth/Permissions.cs` |
| Notifications hook | `Integrations/IWorkflowNotifier.cs` |
| REST API + DTOs | the endpoint stubs + DTO records in each lane folder → `web/openapi.json` → `web/src/api/schema.d.ts` |

## 1. Entities

All names English. Legacy (Czech) names appear only in the mapping column. Every table has
`CreatedAt` / `UpdatedAt` (UTC) where it makes sense, and migrated rows keep their legacy id in `LegacyId`
(`LegacyKey` for users, because physicians and physicists came from two tables).

| Entity (table) | Key columns | Legacy source |
| --- | --- | --- |
| `Patient` (`Patients`) | `BirthNumber` char(10) **unique among live patients**, `LastName`, `FirstName`, `IsDeleted` (default false, added 2026-11-30), `RowVersion` | `Pacient` (`RodneCislo`, `Prijmeni`, `Jmeno`) |
| `Series` (`Series`) | `PatientId` FK, `Number` int ≥ 1, `LegacyCode`, `CtSimulationDate`, `ContouringDate`, `RecordAndVerifyDate` (derived, stored), `StartDate`, `IsArchived` (default false), `IsDeleted` (default false), `Note`, `HasOpenDataIssue`, `RowVersion` | `Serie` (`Nazev`→`Number`+`LegacyCode`, `CtSimDatum`, `ZakresleniDatum`, `OVSDatum`, `ZahajeniDatum`, `Archivovano`, `Odstraneno`, `Poznamka`) |
| `Course` (`Courses`) | `SeriesId` FK, `Number` int ≥ 1, `LegacyCode`, `SiteId`, `TechniqueId`, `MachineId` (all nullable FKs), `IsPlanned`, `IsVerified`, `IsActive`, `Note`, `HasOpenDataIssue`, `RowVersion` | `Kurz` (`Nazev`, `LokalitaID`, `TechnikaID`, `UrychlovacID`, `Naplanovano`, `Overeno`, `Aktivni`) |
| `Site` (`Sites`) | `Name`, `Note`, `ExternalId`, `IsActive` | `Lokalita` |
| `Technique` (`Techniques`) | `Name`, `Note`, `ExternalId`, `PlanningDays`, `RequiresVerification`, `IsActive` | `Technika` (`PocetDnuPlanovani`, `VyzadujeOvereni`) |
| `Machine` (`Machines`) | `Name` (e.g. `LU1`, not unique: two `LU2`), `Note`, `ExternalId` (ARIA machine id, e.g. `TrueBeam_LU1`), `IsActive` | `Urychlovac` (the pack seeds no `ExternalID`; the import sets `TrueBeam_LU1…5` on the active TrueBeams, ids from `PatientActivity.csv`) |
| `User` (`Users`, ASP.NET Identity) | `UserName`/`PasswordHash` (null = no login), `FirstName`, `LastName`, `ExternalId` (ARIA DoctorId), `RoleId` FK, `IsActive`, `MustChangePassword` (set for the seeded admin and when an admin sets/resets the password; see Seed users), `PreferredView`, `NotificationChannel` (`Both` \| `InApp` \| `Email`, default `Both`), `LegacyKey` (`"Lekar:7"`, `"Fyzik:30"`) | `Lekar` + `Fyzik` → `Uzivatel` |
| `Role` (`Roles`) | `Name` (code, unique ignoring case; letters and single hyphens `^[A-Za-z]+(-[A-Za-z]+)*$`, max 50, case kept as typed; fixed for system roles), `DisplayName` (Czech), `Description`, `IsSystem` | – |
| `RolePermission` (`RolePermissions`) | PK (`RoleId`, `Permission`) | – |
| `WorkflowStepDefinition` | PK `Step`, `Order`, `DisplayName`, `ShortCode`, `ResponsibleRole`, `Scope`, `IsReportedToAria`, `DeadlineRule` | – |
| `WorkflowStepState` | `SeriesId`, `CourseId` (course-scoped steps only), `Step`, `Status`, `AssigneeUserId`, `DueDate`, `CompletedAt`, `CompletedByUserId`, `RowVersion` | `FyzikStazeniID`/`StazenoDatumCas`, `LekarKonturaceID`/`KonturaceDatumCas`, `FyzikPlanovaniID`/`PlanovaniDatumCas`, `Kurz.Overeno` |
| `IntakeRecord` | `Source`, `SourceSystem`, `RequestId`, `BatchId`, `IdempotencyKey` (**unique**), `ReceivedAt`, `BirthNumber`, `LastName`, `FirstName`, `CourseCode`, `CtSimulationDate`, `Status`, `Proposal`, `Error`, `ResolvedAt`, `ResolvedByUserId`, `PatientId`, `SeriesId` | `5. pacienti z externich systemu/` |
| `IntakeBatch` | `FileName` (original name), `Source` (`CsvFolder` \| `Upload`), `UploadedByUserId` (upload only), `ReceivedAt`, `Status`, `RowsRead`, `RowsAccepted`, `Error` | CSV folder files, manual uploads |
| `EventRecord` (`Events`) | `OccurredAt`, `UserId`, `Actor`, `Type`, `EntityType`, `EntityId`, `SeriesId`, `PatientId`, `Payload` (JSON), `Reason` | – |
| `OutboxMessage` | `Channel`, `MessageType`, `Payload` (JSON), `Status`, `Attempts`, `NextAttemptAt`, `SentAt`, `LastError`, `SeriesId`, `EventId` | – |
| `Notification` | `UserId` (recipient), `Type` (`StepHandover` \| `DeadlineMissed` \| `MachineChanged`), `Title`, `Body`, `SeriesId`, `StepStateId`, `EventId`, `DedupeKey`, `CreatedAt`, `ReadAt` | – |
| `DataIssue` | `EntityType`, `EntityId`, `Rule`, `Detail`, `Status`, `ResolvedAt`, `ResolvedByUserId`, `ResolutionNote` | – |
| `LegacyImportRun` | `StartedAt`, `FinishedAt`, `Succeeded`, `Report` (JSON of `MigrationReportDto`) | – |

Enums are stored and serialised as their names (`WorkflowStep`, `StepStatus`, `StepScope`, `DeadlineRule`,
`IntakeSource`, `IntakeStatus`, `IntakeProposal`, `IntakeBatchStatus`, `OutboxChannel`, `OutboxStatus`,
`DataIssueStatus`).

### Constraints

- **Hard (database):** FKs, unique `Patients.BirthNumber` (filtered `WHERE IsDeleted = 0`), `Number >= 1` checks, unique `RolePermissions` PK,
  unique `IntakeRecords.IdempotencyKey`, unique `Users.LegacyKey` (filtered, non-null).
- **Filtered unique indexes:** `Series (PatientId, Number) WHERE HasOpenDataIssue = 0 AND IsDeleted = 0` (a deleted series
  doesn't block its number being entered again) and
  `Courses (SeriesId, Number) WHERE HasOpenDataIssue = 0 AND IsActive = 1`. A legacy duplicate gets a `DataIssue` and
  `HasOpenDataIssue = 1`, so it loads. Resolving the issue sets the flag back to 0 only if the row no longer
  collides (otherwise the resolve endpoint returns 409).
- **Soft (app validation, highlights, data issues):** dates in order, planner after contouring, a course per series.

### Numbering

- `Series.Number` and `Course.Number` are integers. Display codes are computed: `C{series}` and
  `C{series}.{course}` (e.g. `C1`, `C1.2`). Never store or parse a free-text name except `LegacyCode`.
- Default: the next free number = `max(existing) + 1` (1 when none). **Deleted series count** in the max, so a default
  number is never reused (in Access the deleted flag kept the name). An explicit number may re-use a deleted one
  (`NumberTaken` looks at live series only); the deleted series then can't be restored (409 `NumberTaken`).
- Override: the user may enter any **unused** number ≥ 1 (higher is the normal case, e.g. a series whose first
  course is `C1.2`). No gaps check. A used number → `DomainException("NumberTaken")` → **409**.
- Migrated rows keep their Access name in `LegacyCode`; a course whose code doesn't match its series
  (`C2.1` under `C1`) keeps `LegacyCode = "C2.1"`, gets `Number = 1` and a `CourseSeriesMismatch` data issue.

### Dates

- `RecordAndVerifyDate` (UI "OVS", "R&V") = `IWorkingCalendar.PreviousWorkingDay(StartDate)`: the nearest working
  day (Mon–Fri, not a Czech public holiday incl. Good Friday and Easter Monday) strictly before `StartDate`.
  Always derived in `IWorkflowService.Recalculate`, never edited.
- "Today" = `IAppClock.Today`, overridable with `App:Today` (env `App__Today=2026-09-14`) because the pack data is
  from September 2026. Every "late", "within 3 days" and "N days to start" calculation uses it.

## 2. Workflow steps

| Order | `WorkflowStep` | UI label | Strip | Responsible role | Scope | ARIA | Due date (`DeadlineRule`) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | `CtSimulation` | CT simulace | – | system | Series | – | – (done when the series is created with a CT date) |
| 2 | `DataDownload` | Stažení dat | S | `MedicalPhysicist` | Series | **yes** | CT date + 1 working day |
| 3 | `Contouring` | Konturace | K | `Physician` | Series | **yes** | `ContouringDate` |
| 4 | `Planning` | Plánování | P | `MedicalPhysicist` | Series | **yes** | `ContouringDate` + max `Technique.PlanningDays` working days, capped by the R&V date |
| 5 | `Verification` | Ověření (QA) | O | `MedicalPhysicist` | **Course** | – | R&V date. `NotApplicable` when the course's technique has `RequiresVerification = false` |
| 6 | `RecordAndVerify` | Zadání do R&V (OVS) | V | `MedicalPhysicist` | Series | – | R&V date |
| 7 | `Start` | Zahájení | Z | `MedicalPhysicist` | Series | – | `StartDate` |

Statuses (`StepStatus`): `Pending` (not reachable yet), `Open` (current), `Done`, `NotApplicable`.
`IWorkflowService.Recalculate` walks the order: the first order level with an unfinished step is `Open`
(all course-scoped Verification states open together), later ones are `Pending`.
**Late** is computed, not stored: `Status = Open && DueDate < Today`.
The **current step** of a series is the lowest-order `Open` step; "who has the series now" is its assignee.

Rules for the step endpoints (lane B, through `IWorkflowService`):
- **Assign:** the assignee's role must equal the step's `ResponsibleRole` (else 409). Writes `StepAssigned`, calls
  `IWorkflowNotifier.StepAssignedAsync` for every assignment change (also re-assignments).
- **Complete:** only an `Open` step. The caller's role must equal `ResponsibleRole` unless they have
  `step.override` (else 403). Sets `Done`, `CompletedAt`, `CompletedByUserId`; recalculates; writes
  `StepCompleted`; optional `nextAssigneeUserId` assigns the newly opened step (a second `StepAssigned`).
  Completing `Verification` sets `Course.IsVerified = true`; completing `Planning` sets `IsPlanned = true` on all
  active courses.
- **Reopen** (undo a mistaken completion, added 2026-11-28): only the **last done step** of the series, i.e. a `Done`
  step with no `Done` step of a higher order (`CtSimulation` never, it is the system's: 409 `StepNotReopenable`). With
  Verification, any done course state of that level qualifies; Planning can't go back while any course is verified.
  Not `Done` → 409 `StepNotDone`; a later step done → 409 `StepNotLastDone` (the Czech message names it). A reason is
  required (400 without one, max 500 characters). Same role rule as complete (403 unless the role matches or
  `step.override`). The step goes back to `Open` (`Recalculate` decides; `Pending` only if odd legacy data has an
  earlier step unfinished), the steps that were `Open` after it go back to `Pending` and **keep their assignees** (and
  due dates). `CompletedAt` / `CompletedByUserId` are **cleared** on the state; the old values stay in the
  `StepReopened` event. Reopening `Verification` sets that course's `IsVerified = false`, reopening `Planning` sets
  `IsPlanned = false` on the active courses (a `CourseUpdated` event each). No `IWorkflowNotifier` call: nothing goes to
  ARIA or e-mail (§ 6).
- Kanban drag to the next column = complete the current step. Drag one column back (to the column of the last done
  step, so a not-applicable QA column is skipped) = reopen it after a dialog asking for the reason. Dragging further
  is refused in the UI.

## 3. Permissions and seed roles

Permissions are code constants (`Auth/Permissions.cs`). A role is a set of permissions stored in the database.
Every endpoint checks a permission via `.RequirePermission(Permissions.X)`, never a role name.

| Permission | Meaning | Physician | MedicalPhysicist | Admin |
| --- | --- | :-: | :-: | :-: |
| `series.read` | see patients, series, lookups, history, statistics | ✓ | ✓ | ✓ |
| `series.edit` | create/edit patients, series, courses | ✓ | ✓ | ✓ |
| `series.assign` | assign people to steps | ✓ | ✓ | ✓ |
| `step.complete` | complete and reopen steps of one's own role | ✓ | ✓ | ✓ |
| `step.override` | complete and reopen steps of any role | | | ✓ |
| `archive.manage` | archive / unarchive series | | ✓ | ✓ |
| `series.delete` | soft-delete and restore series, soft-delete patients, list deleted series (added 2026-11-30) | | | ✓ |
| `intake.read` | see the CT intake queue | ✓ | ✓ | ✓ |
| `intake.confirm` | confirm / reject intake records | | ✓ | ✓ |
| `dashboard.read` | LU1–LU5 dashboard | ✓ | ✓ | ✓ |
| `users.manage` | users | | | ✓ |
| `roles.manage` | roles and their permissions | | | ✓ |
| `dataissues.manage` | data issues, migration report | | | ✓ |
| `outbox.read` | outbox (ARIA, e-mail) | | ✓ | ✓ |
| `outbox.manage` | retry outbox messages | | | ✓ |
| `jobs.run` | run background jobs by hand | | | ✓ |
| `lookups.manage` | lookup tables: sites, techniques, machines (Správa → Číselníky) | | | ✓ |

The system `Admin` role holds every permission: a permission added after a database was seeded is granted to it on
the next start (one `RoleUpdated` event by `system:migration`).

### Seed users

Only `admin` exists in Production (display name "Správce"). Its initial password is `Seed:DemoPassword` (`ADMIN_PASSWORD`,
min. 12 characters); there is **no built-in default**: the app refuses to start while `admin` does not exist and the setting
is missing. `admin` is created with `MustChangePassword = true`.

`fyzik` and `lekar` (demo accounts) are created only when `Seed:DemoUsers=true` (default `true` in Development and the test
host, `false` otherwise; the demo compose sets it). In that mode all three share `Seed:DemoPassword` (e.g. `Demo123!`), the
password length rule is skipped for them and nobody must change it.

| Login | Role | Lane A maps to legacy person (only when the demo users exist) |
| --- | --- | --- |
| `fyzik` | MedicalPhysicist | a legacy physicist (`Fyzik:*`) – the demo user takes over that person's row |
| `lekar` | Physician | a legacy physician (`Lekar:*`) |
| `admin` | Admin | – |

Demo-only defaults (`Legacy:DemoNames`, `Legacy:DemoUsers`, `Seed:DemoForecast`, the `sa` connection string) are off or absent
in `appsettings.json`; `appsettings.Development.json` and the demo compose turn them on.

### Passwords and sessions

- Policy: at least 12 characters, enforced by Identity's validators on every path that sets a password (seed outside demo
  mode, `POST/PUT /api/users`, `POST /api/auth/password`).
- `MustChangePassword`: set when an admin creates a login or sets/resets a password; cleared by `POST /api/auth/password`.
  While set, every `/api/*` call except `GET /api/auth/me`, `POST /api/auth/password`, `POST /api/auth/logout` and
  `POST /api/auth/login` answers **403** with problem `code: "PasswordChangeRequired"`. `MeDto.mustChangePassword` tells the SPA.
- The cookie is validated against the database on every request: a missing or inactive user, or a changed security stamp
  (password set/changed, deactivation) gives **401**. Self-service change keeps the current browser signed in, ends the others.
- Idle timeout: `Auth:IdleTimeoutMinutes` (default 30), sliding.
- Local accounts only: `Auth:Ldap:Enabled=true` makes the app refuse to start ("LDAP login is not implemented yet").

### Database

`Database:AutoMigrate` (default `true`): `false` skips only `MigrateAsync`; the app checks the schema is at the latest migration
(critical log line + exit if not) and still seeds reference data, the admin permission grant, accounts and machine ARIA ids.
`deploy/sql/rtcareflow-migrations.sql` is the idempotent script of all `AppDbContext` migrations
(`tools/db/gen-migrations-script.sh`; CI fails when it is stale). Runtime rights with `AutoMigrate=false`: `db_datareader`,
`db_datawriter`, `EXECUTE`.

Machine clients (CT simulation system) authenticate with `X-Api-Key` (config `Intake:ApiKeys:<system>`), never a user login.

## 4. Event types

Every state change appends exactly one event per entity change, in the same transaction (`IEventLog.Append`
then the caller's `SaveChangesAsync`). Payload JSON: `{ "changes": [{ "field", "old", "new" }], "data": {…} }`.
Nothing is ever updated or deleted; corrections are new events.

| Type | Entity | Payload `data` / `changes` |
| --- | --- | --- |
| `PatientCreated` | Patient | `data: { birthNumber, lastName, firstName, source }` |
| `PatientUpdated` | Patient | `changes` |
| `SeriesCreated` | Series | `data: { number, ctSimulationDate, contouringDate, startDate, intakeId? }` |
| `SeriesUpdated` | Series | `changes` (dates, note; R&V change included) |
| `SeriesArchived` / `SeriesUnarchived` | Series | `reason` |
| `SeriesDeleted` | Series | `changes` (isDeleted false → true), `data: { number }`, `reason` (**required**, max 500) |
| `SeriesRestored` | Series | `changes` (isDeleted true → false), `data: { number, patientRestored }` |
| `PatientDeleted` | Patient | `changes` (isDeleted), `reason` (**required**, max 500) |
| `PatientRestored` | Patient | `changes` (isDeleted true → false); written together with the `SeriesRestored` that caused it |
| `CourseAdded` | Course | `data: { number, siteId, techniqueId, machineId }` |
| `CourseUpdated` | Course | `changes` |
| `StepAssigned` | WorkflowStepState | `data: { step, courseId?, previousAssigneeUserId, assigneeUserId, assigneeName }` |
| `StepCompleted` | WorkflowStepState | `data: { step, courseId?, completedByUserId, nextStep?, nextAssigneeUserId? }` |
| `StepReopened` | WorkflowStepState | `data: { step, courseId?, previousCompletedAt, previousCompletedByUserId, pendingSteps: [{ step, courseId? }] }`, `reason` (required; compensating event) |
| `IntakeReceived` | IntakeRecord | `data: { source, sourceSystem, requestId, proposal }` (no names); actor `system:intake`, or the uploading user for `source = Upload` |
| `IntakeConfirmed` | IntakeRecord | `data: { patientId, seriesId, proposal }` |
| `IntakeRejected` | IntakeRecord | `reason` |
| `DataIssueResolved` | DataIssue | `data: { rule }`, `reason` |
| `RoleCreated` / `RoleUpdated` | Role | `changes` (code, name, description, permissions), `data: { added, removed }` |
| `RoleDeleted` | Role | `changes` (code, name, description, permissions → null), `data: { name, displayName, permissions }` |
| `LookupCreated` / `LookupUpdated` | Site \| Technique \| Machine | `changes` (name, note, externalId, isActive; planningDays, requiresVerification for a technique) |
| `UserCreated` / `UserUpdated` | User | `changes` (never passwords) |
| `LegacyImported` | LegacyImportRun | `data: { runId, counts }` |
| `PatientActivityImported` / `PatientActivityReset` | PatientActivity (id 0) | `data: { fileName, rows, skipped, firstDay, lastDay }` (no patient data) |

`Actor` is the user's name, or `system:intake`, `system:migration`, `system:jobs`.

## 5. REST API

All paths under `/api`; JSON with camelCase; enums as strings; dates `yyyy-MM-dd`; timestamps UTC ISO-8601.
Errors are RFC 7807 problem details (`400` validation, `401` not logged in, `403` missing permission,
`404`, `409` business-rule conflict, `501` stub). The OpenAPI document is at `/openapi/v1.json` and the explorer
at **`/api/docs`** (Scalar). DTO field lists: see `web/openapi.json` or the C# records named below.

### Concurrent edits (added 2026-11-30)

Until now the last write silently won. Now a **form save is refused when the record it edits changed after the form was
read**, and only then: a colleague changing a *different* record (assigning a step while you edit the dates) does not
block your save.

- **Optimistic concurrency per record.** `Patient`, `Series`, `Course` and `WorkflowStepState` have a SQL Server
  `rowversion` (`RowVersion`), exposed as the opaque base64 string **`version`** on `PatientDto`, `PatientDetailDto`,
  `PatientSummaryDto`, `SeriesDetailDto`, `SeriesListItemDto`, `CourseDto` and `StepDto`. Treat it as opaque; compare nothing.
- **Form endpoints require `version`** (400 `Validation` when missing or not base64): `PUT /api/patients/{id}`,
  `PUT /api/series/{id}` (dates and note), `PUT /api/courses/{id}` (also the machine picker and the technique save) and
  `POST /api/series/{id}/archive`. It is the `version` **of the target row only** (the series' for series and archive, the
  course's for a course, never the series' for a course save). The client takes it when the form opens (or from a fresh read),
  never live from props at submit.
- **The server compares explicitly, before any "nothing changed" early return** (an unchanged save with a stale version is still
  a conflict), then pins it as the EF original value of the target entity, so a write that races between the check and the
  commit fails as well.
- **Conflict = `409` problem details** with `code: "ConcurrencyConflict"` and the extensions `changedBy` (the name of the person behind the
  newest event of that entity, formatted „Jméno Příjmení“ for prose, or null for a system actor or when unknown) and `changedAt` (its `occurredAt`, UTC, or null). A `DbUpdateConcurrencyException`
  is mapped to the same response, never a 500. The client shows *„Záznam mezitím upravil někdo jiný. Poslední změna: {Jméno Příjmení}, {HH:MM}.“* inside the dialog with
  **Načíst znovu** (re-read, keep what was typed) and **Přesto uložit** (resend with the fresh `version`; there is no force flag).
- **Single-click actions** (assign, complete, reopen, kanban drop, hand-over) send no version. Their state checks stay
  (`StepNotOpen`, `StepClosed`, `StepNotLastDone` …) and are evaluated on the committed state.
- **Writes to one series are serialised.** Every transaction that changes a series, its courses or its steps first takes a
  row lock on the series (`SELECT … FROM Series WITH (UPDLOCK, ROWLOCK)`, in `SeriesService.LoadTrackedAsync` /
  `LockSeriesAsync`) and re-checks its preconditions after it. This is why two parallel "Hotovo" on one step complete it
  once (the other gets 409 `StepNotOpen`, one `StepCompleted`, one e-mail/ARIA message) and why two parallel QA completions
  on two courses of one series still open the next step.
- `POST /api/dashboard/machines/rebalance-apply` maps a lost race to its existing 409 `StaleRebalancePreview`.

### Auth, users, roles (lane B)

| Verb + path | Request | Response | Permission |
| --- | --- | --- | --- |
| `POST /api/auth/login` | `LoginRequest` | `MeDto` (sets cookie) | anonymous |
| `POST /api/auth/logout` | – | 204 | anonymous |
| `POST /api/auth/password` | `ChangePasswordRequest` (`currentPassword`, `newPassword`) | 204; 400 wrong current / policy | logged in (also while `mustChangePassword`) |
| `GET /api/auth/me` | – | `MeDto` (incl. `permissions[]`, `preferredView`, `today` = the app's clinical today) | logged in |
| `PUT /api/auth/me/preferences` | `UpdatePreferencesRequest` | 204 | logged in |
| `GET /api/users` | – | `UserDto[]` | `users.manage` |
| `POST /api/users` | `CreateUserRequest` | `UserDto` 201 | `users.manage` |
| `PUT /api/users/{id}` | `UpdateUserRequest` | `UserDto` | `users.manage` |
| `GET /api/roles` | – | `RoleDto[]` | `roles.manage` |
| `POST /api/roles` | `SaveRoleRequest` | `RoleDto` 201 | `roles.manage` |
| `PUT /api/roles/{id}` | `SaveRoleRequest` | `RoleDto` / 400 `InvalidRoleCode` / 409 code taken or system role code changed | `roles.manage` |
| `DELETE /api/roles/{id}` | – | 204 / 409 `SystemRole` / 409 `RoleInUse` (a user has it, active or not, or a workflow step is its responsibility); deletes its permissions | `roles.manage` |
| `GET /api/permissions` | – | `PermissionDto[]` | `roles.manage` |

`POST`/`PUT /api/roles` validate a new or changed code (rule in § 1, `Role`); an existing code that predates the
rule may stay unchanged.

### Lookup tables – Správa → Číselníky (lane B)

| Verb + path | Request | Response | Permission |
| --- | --- | --- | --- |
| `GET /api/admin/sites` | – | `LookupAdminItemDto[]` (inactive included, `courseCount`) | `lookups.manage` |
| `POST /api/admin/sites` | `SaveLookupItemRequest` | `LookupAdminItemDto` 201 / 409 | `lookups.manage` |
| `PUT /api/admin/sites/{id}` | `SaveLookupItemRequest` | `LookupAdminItemDto` / 409 | `lookups.manage` |
| `GET /api/admin/techniques` | – | `TechniqueAdminDto[]` | `lookups.manage` |
| `POST /api/admin/techniques` | `SaveTechniqueRequest` | `TechniqueAdminDto` 201 / 409 | `lookups.manage` |
| `PUT /api/admin/techniques/{id}` | `SaveTechniqueRequest` | `TechniqueAdminDto` / 409 | `lookups.manage` |
| `GET /api/admin/machines` | – | `LookupAdminItemDto[]` | `lookups.manage` |
| `POST /api/admin/machines` | `SaveLookupItemRequest` | `LookupAdminItemDto` 201 / 409 | `lookups.manage` |
| `PUT /api/admin/machines/{id}` | `SaveLookupItemRequest` | `LookupAdminItemDto` / 409 | `lookups.manage` |

No delete: courses reference these rows, so `isActive = false` retires one. `GET /api/lookups` still returns every
row with its `isActive`, and the forms offer only the active ones; existing courses keep an inactive row. Rules:
`name` required (max 100), `externalId` max 50 (its id in ARIA or another external system), `planningDays` 0–30 or
null; two **active** rows of one kind may not share a name (409 `LookupNameTaken`), inactive duplicates are fine
(the pack has an old inactive `LU2`). A technique's `planningDays` / `requiresVerification` apply when a series' due
dates are next recalculated.

### Patients, series, courses, steps (lane B)

| Verb + path | Request | Response | Permission |
| --- | --- | --- | --- |
| `GET /api/lookups` | – | `LookupsDto` (sites, techniques, machines, assignable users, step definitions) | `series.read` |
| `GET /api/patients?search=` | – | `PatientDto[]` | `series.read` |
| `GET /api/patients/{id}` | – | `PatientDetailDto` | `series.read` |
| `POST /api/patients` | `CreatePatientRequest` | `PatientDto` 201 / 409 birth number exists | `series.edit` |
| `PUT /api/patients/{id}` | `UpdatePatientRequest` (`version` required) | `PatientDto` / 409 `ConcurrencyConflict` | `series.edit` |
| `POST /api/patients/{id}/series` | `CreateSeriesRequest` | `SeriesDetailDto` 201 / 409 number taken | `series.edit` |
| `GET /api/series?filter=&machineId=&search=&sort=&page=&pageSize=` | – | `SeriesListResponse` (items + total + `kpis`) | `series.read` |
| `GET /api/series/export.csv?…same…` | – | `text/csv` (UTF-8 BOM, `;`, Czech headers = classic table columns) | `series.read` |
| `GET /api/series/{id}` | – | `SeriesDetailDto` | `series.read` |
| `PUT /api/series/{id}` | `UpdateSeriesRequest` (`version` required) | `SeriesDetailDto` / 409 `ConcurrencyConflict` | `series.edit` |
| `POST /api/series/{id}/archive` | `ArchiveSeriesRequest` (`version` required) | `SeriesDetailDto` / 409 `ConcurrencyConflict` | `archive.manage` |
| `DELETE /api/series/{id}` | `DeleteRequest` (`reason` required) | 204 / 400 no reason / 404 unknown or already deleted | `series.delete` |
| `POST /api/series/{id}/restore` | – | `SeriesDetailDto` / 409 `NotDeleted`, `NumberTaken`, `BirthNumberExists` | `series.delete` |
| `GET /api/series/deleted` | – | `DeletedSeriesDto[]` (who, when, why, `patientDeleted`) | `series.delete` |
| `DELETE /api/patients/{id}` | `DeleteRequest` (`reason` required) | 204 / 400 no reason / 409 `PatientHasSeries` | `series.delete` |
| `GET /api/series/{id}/history` | – | `EventDto[]` (newest first) | `series.read` |
| `POST /api/series/{id}/courses` | `CreateCourseRequest` | `SeriesDetailDto` 201 / 409 | `series.edit` |
| `PUT /api/courses/{id}` | `UpdateCourseRequest` (`version` required) | `SeriesDetailDto` / 409 `ConcurrencyConflict`; a changed `machineId` notifies the planning physicist (§ 6) | `series.edit` |
| `POST /api/steps/{id}/assign` | `AssignStepRequest` | `SeriesDetailDto` / 409 role mismatch | `series.assign` |
| `POST /api/steps/{id}/complete` | `CompleteStepRequest` | `SeriesDetailDto` / 403 role / 409 not open | `step.complete` |
| `POST /api/steps/{id}/reopen` | `ReopenStepRequest` (`reason` required) | `SeriesDetailDto` / 400 no reason / 403 role / 409 not the last done step | `step.complete` |
| `GET /api/statistics?groupBy=Machine\|Site\|Technique\|Physician\|Physicist` | – | `StatisticsRowDto[]` | `series.read` |

#### Soft delete (added 2026-11-30; AC-WF-10/11)

Admin only (`series.delete`), never a hard delete. Series delete/restore go through `IWorkflowService`
(`DeleteSeriesAsync`, `RestoreSeriesAsync`); a patient delete is `PatientService`.

- **Series:** `Series.IsDeleted = true` + `SeriesDeleted` with the mandatory reason. A deleted series is invisible
  everywhere (lists, archive, detail → 404, statistics, dashboards, deadline check, intake proposals); FHIR still serves it
  with `EpisodeOfCare.status = entered-in-error`. Its steps/courses/events stay untouched.
- **Restore:** `SeriesRestored`; 409 `NumberTaken` when a live series of the patient took the number meanwhile. If the
  patient was deleted too, it is restored in the same transaction (`PatientRestored`; 409 `BirthNumberExists` when a new
  patient took the birth number).
- **Patients:** deletable only without live series (409 `PatientHasSeries`). A deleted patient is hidden from
  `GET /api/patients`, `GET /api/patients/{id}` (404), the FHIR `Patient` search/read, and the intake proposal; its
  birth number can be entered again (unique index filtered on `IsDeleted = 0`). There is no standalone patient restore.
- **Outbox:** messages already sent stay as they are. Pending/failed messages of a deleted series are **not delivered
  while it is deleted** (the sender skips them) and go out if it is restored; nothing new is created, because a deleted
  series can't be changed. In-app notifications already created stay (their link shows "not found").

#### Series filters (`SeriesFilter`, the Access toolbar)

Default list (`All`) = not archived, not deleted. Every filter except `Archived` also excludes archived rows.

| `filter` | UI chip | Meaning |
| --- | --- | --- |
| `All` | Vše | all active series |
| `Mine` | Moje | an `Open` step is assigned to the caller |
| `StartingWithin3Days` | Méně než 3 dny | `Today <= StartDate <= Today + 3` |
| `ReadyForPlanning` | K plánování | `Contouring` done and `Planning` not done |
| `IncompleteRecords` | Neúplné záznamy | no `ContouringDate`, or `ContouringDate` set but no Planning assignee, or no course |
| `ContouringOverdue` | Nezakresleno včas | `Contouring` not done and `ContouringDate < Today` |
| `Archived` | Archiv | `IsArchived = true` |

`machineId` (chip "Přístroj") = any course on that machine. `search` matches birth number, last name or first name.
KPIs: `contouringOverdue` (= filter above), `waitingForPlanner` (ContouringDate set, no Planning assignee),
`startingWithin3Days`, `awaitingVerification` (any `Verification` step `Open`).
Highlights per row: `missingContouringDate`, `missingPlanner` (ContouringDate set, no Planning assignee),
`hasOverdueStep` (any late step).

### Intake (lane D)

| Verb + path | Request | Response | Auth |
| --- | --- | --- | --- |
| `POST /api/v1/ct-simulations` | `CtSimulationRequest` (`patientId`, `lastName`, `firstName`, `courseId`, `ctSimDate` – as `pacient.json`); optional header `X-Request-Id` | **202** `IntakeAcceptedDto` (`intakeId`, `status`, `proposal`, `replayed`); **400** validation problem with field errors; **401** bad key | header `X-Api-Key` |
| `GET /api/intake?status=` | – | `IntakeRecordDto[]` | `intake.read` |
| `POST /api/intake/confirm` | `IntakeDecisionRequest` (`ids[]`) | `IntakeDecisionResultDto[]` | `intake.confirm` |
| `POST /api/intake/reject` | `RejectIntakeRequest` | `IntakeDecisionResultDto[]` | `intake.confirm` |
| `GET /api/intake/batches` | – | `IntakeBatchDto[]` (incl. `source`, `uploadedByName`) | `intake.read` |
| `POST /api/intake/batches/{id}/retry` | – | `IntakeBatchDto`; **409** for an uploaded batch (upload the fixed file again) | `intake.confirm` |
| `POST /api/intake/upload` | `multipart/form-data`, one file in field `file` | `IntakeUploadResultDto` (`batch`, `rowsQueued`, `rowsDuplicate`, `rowsRejected`, `rows[]` = not-queued rows: `line`, `outcome` `Duplicate`\|`Rejected`, `intakeId`, `errors[]`); **400** problem (Czech `title`) for a file that can't be read | `intake.confirm` |

Rules: idempotency key = SHA-256 of (birth number, course code, CT date); a replay returns the existing record with
`replayed = true` and creates nothing. `courseId` `C{s}.{c}` → series `s`. `Proposal` is computed at receipt and
re-checked at confirm: no patient → `NewPatientAndSeries`; patient exists, series `s` missing →
`ExistingPatientNewSeries`; series `s` exists → `SeriesExists` (confirm marks it `Skipped`, creates nothing).
Confirm creates the patient (if new) and the series with that number via `IWorkflowService.CreateSeriesAsync`
(`CtSimulationDate` set → `CtSimulation` Done, `DataDownload` Open), plus course `c` via `AddCourseAsync`.
CSV folder: `Intake:Folder` (default `./data/intake`), files `*.csv` with header
`PatientId,LastName,FirstName,CourseId,CtSimDate` (`dd.MM.yyyy`), UTF-8, separated by `,` or `;` (taken from the header line;
the pack's sample files and Czech Excel use `;`, and row errors name the detected separator); processed files move to `processed/`,
failed ones to `failed/` (retry moves them back).
Manual upload (`POST /api/intake/upload`, Import page "Nahrát CSV"): the same format and the same code path as the
folder (`IntakeCsv` + `IntakeFolderProcessor.ImportAsync`), records `Source = Upload`, `SourceSystem = csv-upload`,
`RequestId` = file name. Limits: `.csv` only, at most 10 MB, UTF-8 with or without BOM (other encodings are refused,
in the folder too). A file-level problem (encoding, a header that is neither `,`- nor `;`-separated, missing columns, empty, no rows) is a 400 and records
nothing; otherwise a batch is recorded, valid rows are queued (idempotent: a row already in the queue is `Duplicate`)
and any rejected row marks the batch `Failed`, as in the folder. The file itself is not stored. Permission
`intake.confirm`, because uploading writes to the queue (`intake.read` only shows it).

### Integrations, dashboard (lane D)

| Verb + path | Request | Response | Permission |
| --- | --- | --- | --- |
| `GET /api/outbox?status=&channel=&take=` | – | `OutboxMessageDto[]` (newest first) | `outbox.read` |
| `POST /api/outbox/{id}/retry` | – | `OutboxMessageDto` | `outbox.manage` |
| `GET /api/series/{id}/integration-log` | – | `OutboxMessageDto[]` for that series | `series.read` |
| `POST /api/admin/jobs/deadline-check` | – | `JobResultDto` (`lateSteps`, `notificationsCreated`, `emailsQueued`) | `jobs.run` |
| `GET /api/notifications?unreadOnly=&take=` | – | `NotificationListDto` (`unreadCount`, `items` newest first) – own only | logged in |
| `POST /api/notifications/{id}/read` | – | `NotificationDto` (404 for someone else's) | logged in |
| `POST /api/notifications/read-all` | – | `MarkReadResultDto` | logged in |
| `GET /api/notifications/settings` | – | `NotificationSettingsDto` (`channel`) – own | logged in |
| `PUT /api/notifications/settings` | `NotificationSettingsDto` | `NotificationSettingsDto`; 400 for an unknown channel | logged in |
| `POST /api/v1/dashboard/patient-activities` | One `PatientActivityRequest` JSON object (one ARIA `PatientActivity.csv` row: `appointmentDateTime`, `activityStartDateTime`, `activityEndDateTime`, `activityNameENU`, `dimPatientID`, `patientFirstName`, `appointmentStatus`, `appointmentStatus1`, `machineId`, `ctrPrimaryOncologistSer`) | **202 Accepted** `PatientActivityAcceptedDto` (`accepted`); **400** validation problem; **401** invalid key | `X-Api-Key` (`Dashboard:ApiKeys:<system>`) |
| `GET /api/dashboard/machines?date=` | – | `MachineDashboardDto` (machines LU1–LU5 × days `date ± 2`; default `date` = `Today`) | `dashboard.read` |
| `GET /api/dashboard/machines/rebalance-preview?group=&from=&days=` | – | `MachineRebalanceDto` (eligible course count, suggested moves, per-machine before/after daily and peak utilisation) / 404 unknown group | `dashboard.read`, `series.read` |
| `POST /api/dashboard/machines/rebalance-apply` | `ApplyMachineRebalanceRequest` (`group`, optional `from`/`days`, `revision` from the reviewed preview) | `ApplyMachineRebalanceDto` (`applied`) / 409 stale preview | `dashboard.read`, `series.read`, `series.edit` |
| `GET /api/dashboard/patient-activity` | – | `PatientActivitySourceDto` (origin `Pack`/`Upload`, file, rows, first/last day, last 20 uploads) | `intake.read` |
| `POST /api/dashboard/patient-activity` | multipart `file` (ARIA export CSV, ≤ 50 MB) | `PatientActivityImportDto`; 400 with a Czech `title` for a file it can't read (data unchanged) | `intake.confirm` |
| `DELETE /api/dashboard/patient-activity` | – | `PatientActivityImportDto` (back on the pack's file); 409 when nothing was uploaded | `intake.confirm` |

Each POST is one row, not a CSV upload or a batch. Rows are appended as JSON Lines to
`Dashboard:IncomingActivityPath` (default `./data/aria-activity/incoming.ndjson`) and included alongside the
configured `PatientActivity.csv` in the dashboard calculation. The API key is machine-to-machine authentication;
patient fields are not written to application logs. Configure keys with `Dashboard:ApiKeys:<system>` and keep them
outside source control. Each accepted row adds a `PatientActivityImported` event with counts/date range only and actor
`system:aria`.

Dashboard machines: a `PatientActivity.csv` `MachineId` (`TrueBeam_LU1`) is matched to `Machine.ExternalId` (ignoring case;
an active machine wins a tie) and shown under that machine's `Name`; with no match, the part after the last `_` is the
name. Columns = the active machines with an `ExternalId` (none → `LU1`–`LU5`) plus any machine found in the data.

The rebalance preview uses 1–40 working days (default 15) from the forecast date or a later `from` date.
Only active machines in the selected group with forecast data are eligible. The preview considers unplanned courses
with an explicit upcoming start date, one forecast course per patient, and starts beyond both machines' booking
horizons. It holds start dates and ARIA bookings fixed. A move may not create or worsen a new-patient overload.
Confirmation recomputes the preview and applies the matching revision in a serializable transaction. Each reassignment
uses the same course history and notification rules as the individual machine change.

### Data issues, migration (lane A)

| Verb + path | Request | Response | Permission |
| --- | --- | --- | --- |
| `GET /api/data-issues?status=&rule=` | – | `DataIssueDto[]` | `dataissues.manage` |
| `POST /api/data-issues/{id}/resolve` | `ResolveDataIssueRequest` | `DataIssueDto` / 409 still collides | `dataissues.manage` |
| `GET /api/admin/migration-report` | – | `MigrationReportDto` (last run) | `dataissues.manage` |

Data issue rules (`Legacy/DataIssueRules.cs`): `DuplicateCourseNumber`, `CourseSeriesMismatch`,
`DuplicateSeriesNumber`, `UnparsableCode`, `MissingReference`. Expected for the pack: 4 series with a duplicate
course number, 1 course/series mismatch. Allowed patterns are reported as `observations`, not issues: series
numbered above 1 without a C1 (12), series without a course (26), start date without contouring date (31).

### Health and docs

`GET /health` (anonymous; the process is alive), `GET /health/ready` (anonymous; 200 `Healthy` only when the database answers, else 503;
the container healthcheck uses it). `GET /openapi/v1.json` and `GET /api/docs` exist only when `Docs__Enabled` is true (default: development
only; in production they need a login) and answer 404 otherwise. Endpoints added after the freeze are documented where they
belong, not here: the dashboard forecast (`/api/dashboard/machines/forecast`, `/suggestion`) and
`POST /api/v1/dashboard/patient-activities/csv` in [DEPLOYMENT.md](DEPLOYMENT.md), the read-only `/fhir/r4/*` in [FHIR.md](FHIR.md);
the generated `web/openapi.json` is the complete list.

## 6. ARIA message contract (lane D)

`IWorkflowNotifier.StepAssignedAsync` runs for every assignee change of a step with `IsReportedToAria`
(`DataDownload`, `Contouring`, `Planning`), first assignment and every re-assignment. It adds one
`OutboxMessage` in the same transaction. Our outbound message (`OutboxMessage.Payload`, `MessageType =
"AssignmentNotice"`):

```json
{
  "action": "Contouring",              // DataDownload ("staženo") | Contouring ("lékař") | Planning ("plánuje")
  "patient": { "birthNumber": "8611156316", "lastName": "Bondarenko", "firstName": "Jitka" },
  "series": { "id": 123, "code": "C2" },
  "courses": ["C2.1"],
  "worker": { "userId": 17, "externalId": "DR017", "name": "Novák Jan", "role": "Physician" },
  "actionAt": "2026-09-17T08:15:00Z",  // when the assignment happened (event time)
  "eventId": 4711
}
```

`sentAt` is set when delivered (`OutboxMessage.SentAt`, and written into the batch file / ARIA `Comment`).

**Reopened steps send nothing.** ARIA only hears who is assigned to a step, never that a step is done, so a reopen
(§ 2) changes nothing ARIA knows: the assignees stay. There is no correction or "un-complete" message in this contract.
A hand-over notification or e-mail already sent for the step that opened after it is not withdrawn.

**Channel by role** (from `Zadání.txt`: REST or batch file, whichever the target supports):

- **Physician** (`Contouring`) → `Channel = AriaApi`: ARIA Access REST gateway
  `POST {Aria:BaseUrl}/Gateway/Service.svc/interop/rest/Process`, headers `ApiKey: {Aria:ApiKey}`,
  `Authorization: Basic base64({Aria:UserName}:{Aria:Password})`, body `UpdateDoctorAssignedToPatientRequest`:

  ```json
  {"__type":"UpdateDoctorAssignedToPatientRequest:http:\/\/services.varian.com\/AriaWebConnect\/Link",
   "Attributes":null,
   "AreaName":{"Value":"RT-CareFlow"},
   "Comment":{"Value":"RT-CareFlow Contouring C2/C2.1 at 2026-09-17T08:15:00Z, sent 2026-09-17T08:15:02Z"},
   "DoctorId":{"Value":"DR017"},          // User.ExternalId (≤16 chars); fallback "RTCF" + userId
   "IsOncologist":{"Value":true},          // role == Physician
   "IsPrimary":{"Value":true},
   "IsTimeStampCheckRequired":{"Value":false},
   "PatientId":{"Value":"8611156316"},     // Patient.BirthNumber (≤25 chars)
   "TimeStamp":null}
  ```

- **Medical physicist** (`DataDownload`, `Planning`) → `Channel = AriaBatchFile`: one CSV per message in
  `Aria:BatchFolder` (default `./data/aria-out`), name `rtcf-assignment-{yyyyMMddHHmmss}-{outboxId}.csv`,
  UTF-8, `;`, header
  `Action;PatientId;LastName;FirstName;SeriesCode;CourseCodes;WorkerId;WorkerName;WorkerRole;ActionAt;SentAt`.

Delivery: a hosted service polls `Pending`/`Failed` messages with `NextAttemptAt <= now`; on failure
`Attempts++`, `LastError`, `NextAttemptAt = now + 2^attempts × 5 s` (max 5 min); after 10 attempts → `Dead`.
`POST /api/outbox/{id}/retry` resets it to `Pending`.

**Notifications – e-mail and in-app** (in-app added 2026-11-28). Each user picks the channel in the bell panel
(`User.NotificationChannel`: `Both` default, `InApp`, `Email`).
- **Hand-over** (`StepHandover`): for the new assignee when a step's assignee is set by someone else or the next step
  opens with an assignee (once per step and assignee within 5 min), written by `IWorkflowNotifier` in the same
  transaction as the change – a `Notification` row and/or an `OutboxMessage` (`Channel = Email`,
  `MessageType = "StepHandover"`) with the series code and a link to the series detail.
- **Machine change** (`MachineChanged`, added 2026-11-28): when `PUT /api/courses/{id}` changes a course's `machineId`
  (moved, first set or cleared; any other field alone sends nothing). `SeriesService.UpdateCourseAsync` saves the
  `CourseUpdated` event, then `IWorkflowNotifier.CourseMachineChangedAsync` adds the rows, one transaction. Recipient:
  the assignee of the series' `Planning` step; if it has none, whoever completed it (`CompletedByUserId`); if neither,
  nobody (no plan is being made yet, and whoever takes Planning sees the new machine). Never the user who made the
  change; an inactive user gets nothing. A `Notification` and/or an `OutboxMessage` (`Channel = Email`,
  `MessageType = "MachineChanged"`), as the recipient's channel says, once per change (`DedupeKey`
  `machine:{courseId}:{eventId}`). Title `Změna přístroje – kurz C1.1`, e-mail subject
  `RT-CareFlow: změna přístroje – kurz C1.1`, text `Kurz C1.1 přesunut z LU1 na LU3.` (or `má nově přístroj LU3.` /
  `už nemá přístroj (byl LU1).`) + ` Změnil(a) {user}.` + ` Důvod: {reason}` (reason cut at 300 characters); the
  e-mail adds the series link.
- **Missed deadlines** (daily job 07:00, and `POST /api/admin/jobs/deadline-check`): in-app, one `DeadlineMissed`
  notification per late step (once per step per day); e-mail, **one summary per user per day**
  (`MessageType = "DailySummary"`) listing all their late steps with step, series code, due date, delay and link.
  There are no per-step deadline e-mails.

**Machine changes send nothing to ARIA.** ARIA Access has no request that moves a course or plan to another
machine: the course/plan requests are read-only (`GetPatientCoursesAndPlanSetupsRequest`, `GetPatientPlanTxFieldsRequest`
… return `MachineId`), and `UpdateMachineAppointmentRequest` only reschedules an existing appointment on the same
`MachineId` (`NewStartDateTime`/`NewEndDateTime`, no new machine) – reference guide, Appointment Handling and
Radiation Therapy Data Handling. Moving would mean cancelling and re-creating appointments, which RT-CareFlow doesn't own.

In-app notifications show in the bell in the app shell (polled every 15 s); a click marks one read and opens the
series detail. Neither channel contains a birth number or a patient name.

**Fake ARIA** (`RtCareFlow.FakeAria`) accepts the same URL, headers and JSON for
`UpdateDoctorAssignedToPatientRequest`, `GetDoctorsAssignedToPatientRequest`,
`GetPatientCoursesAndPlanSetupsRequest`, `GetMachineAppointmentsRequest`; validation and error texts as in the
reference guide; `GET/POST /api/fail-mode` toggles failures; `/` is the live request console.

## 7. Access-led pilot

- `Pilot__Mode=mirror` reads one complete `.accdb` copy from `Pilot__AccessFolder` (default `/data/access`) using `mdb-export`. The watcher checks for new/changed files and polls again after `Pilot__SyncMinutes` (default 60).
- The patient/series Access table is split into `Patient` and `Series`, with the same source row ID in each table's `LegacyId`. Courses use their own Access IDs. Repeated sync preserves RT-CareFlow IDs. Absent Access series/patients are soft-deleted, and absent courses become inactive. Core-only rows stay outside the source ID mapping. Clinicians and lookups are imported when missing, and administrators own existing RT-CareFlow clinician and lookup settings.
- Unmappable patients and courses with missing parents appear in `DataIssues` under `AccessSeries` or `AccessCourse` with the source row ID. Existing data issue rules and the workflow recalculation apply to mapped records.
- Each successful run writes `PilotSyncRun` in the same transaction as the update, including snapshot hash, timestamps and counts. A byte-identical copy records another successful check with zero changes and no events. Changed snapshots append `PilotSynced` and the entity change events as `system:migration`. Derived step changes use `PilotStepUpdated`.
- `GET /api/pilot/status` (`series.read`) returns `isMirror` and `lastSync`. `POST /api/pilot/sync` (`dataissues.manage`) synchronously reads the current snapshot and returns `finishedAt`, input series/course counts, change totals and unmapped row count. A failed read rolls back the run and returns 409 for manual requests.
- Clinical mutations return 409 `PilotReadOnly`. Users, roles, lookups, authentication, personal view preferences, inbound ARIA dashboard updates and manual pilot sync retain their normal policies. CT intake and its watcher are paused. The outbox dispatcher, deadline scheduler and workflow notifications are paused, including in-app notifications.
