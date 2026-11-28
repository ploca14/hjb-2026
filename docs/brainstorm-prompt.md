# RT-CareFlow – brainstorm prompt

Repo copy of the shared doc https://claude.ai/artifact/JhMiw24J8MncqbfpA8LaGA (the doc is the source
of truth). Paste everything below the line into the agent.

---

This is the brief we hand to an AI agent (or a new teammate) to plan RT-CareFlow for Hack jak Brno 2026.

## Who we are and what we are building

We are a team of 4 at Hack jak Brno 2026 (27.–29. 11. 2026) working on the **RT-CareFlow** challenge
from Masarykův onkologický ústav (MOÚ). The demo is on **Sunday 29. 11. at [TIME]**; plan for roughly
24 hours of work left.

RT-CareFlow replaces a Microsoft Access app, in use since 2014, that tracks the contouring and planning
of radiotherapy: who has each treatment series in hand, which deadlines are at risk and what is done.
Today it has:

- no roles or permissions
- no API link to Varian ARIA/Eclipse
- no email notifications
- a lot of manual data entry
- a denormalized, layman-made database

The challenge materials are in the MOÚ pack `07-rt-careflow/`; file paths below refer to it.

## What the customer counts as success in 48 hours

These five must be in the demo. Everything in the wishlist ranks after them.

1. User login and permission management.
2. A list of patients and series with their current status.
3. Creating new patients, including automatic loading from the external system.
4. Recording, updating and tracking the individual work steps, with deadlines.
5. Migrating the existing Access data into the new app.

## Domain you must model

Workflow of a series (highlighted steps 2–4: the assignee is reported to ARIA whenever it is set or changed):

1. CT simulation – **entry point**: the external CT simulation system calls our API
2. Data download – medical physicist *(reported to ARIA)*
3. Contouring – physician *(reported to ARIA)*
4. Planning – medical physicist *(reported to ARIA)*
5. Dosimetric QA – only if the technique requires it
6. R&V entry – treatment entered in the record & verify system
7. Start – daily treatment on a linac, LU1–LU5

A **Patient** has **Series**; a Series has **Courses**. A Series is one radiotherapy treatment episode
(C1, C2, …): it runs from CT simulation through contouring, planning and QA to the start of daily
treatment, which can last weeks. A Course (C1.1, C1.2, …) is a part of that treatment with its own Site,
Technique (RA, 3DCRT, IMRT, SRS, …), Machine and `IsPlanned` / `IsVerified` flags, e.g. a boost or a
re-plan after a new CT. Verification (step 5) applies only to techniques with
`Technique.RequiresVerification`.

Rules from `1. puvodni verze aplikace/Popis funkci.txt`:

- `RecordAndVerifyDate` = the nearest preceding working day (Mon–Fri, using Czech public holidays) before `StartDate`.
- No `ContouringDate` → highlight the series.
- `ContouringDate` set but no planning physicist → highlight the series.
- Series can be archived.
- Statistics by machine, site, physicist and physician.

The filters from the Access app must exist as SQL views or query endpoints: `StartingWithin3Days`,
`ReadyForPlanning`, `IncompleteRecords`, `ContouringOverdue`, plus statistics by machine and by site.
Only their UI labels are Czech. The old screens are in `Obrazovky.pdf`.

### Entry point: the CT simulation API

Every series starts when a patient finishes CT simulation (step 1). The external CT simulation system
calls our REST endpoint, and that call is how data enters RT-CareFlow.

- One endpoint, e.g. `POST /api/v1/ct-simulations`, with birth number, last name, first name, course id
  and CT simulation date (fields as in `pacient.json`).
- Fully documented in the OpenAPI specification, with request and response examples and error codes,
  and browsable in Swagger UI.
- Machine-to-machine authentication per source system (API key or OAuth client credentials), never a user login.
- Idempotent: sending the same patient, course and date twice gives the same result, no duplicates.
- Invalid input returns `400` with problem details listing the fields; an accepted call returns `202`
  with the intake id and its status.
- The call creates an **intake record**, not a patient. Staff review and confirm it, per the customer's
  rule that nothing is created without confirmation. Confirming creates the Patient (if new) and the
  Series with `CtSimulationDate` set, and step 2 (data download) becomes the first open task.
- Every call is recorded in the intake history: received at, source system, request id, result, error.
- The CSV shared-folder import from the pack stays as a fallback for systems that cannot call an API,
  and feeds the same intake queue.

## Tech stack (decided)

| Layer | Choice |
| --- | --- |
| Backend | ASP.NET Core on .NET 10 (LTS), EF Core |
| Database | Microsoft SQL Server |
| Frontend | React (TypeScript), served as static files by the same app |
| Architecture | One monolithic web app + one database; background jobs as hosted services; no microservices or broker |
| API types | OpenAPI document from .NET 10's built-in support, TypeScript client generated from it |
| Deployment | `docker compose up` starts the app and `mcr.microsoft.com/mssql/server`; migrations and seed on startup; config from environment variables; health checks |
| Language | UI in Czech; code, comments and identifiers in English |

The SQL Server image is x64-only and runs under emulation on Apple Silicon Macs.

## Customer insights

### Normalize the database

Start from the target schema and scripts the customer already gave us; don't design from scratch.

- `2. migrace do mssql/` – the customer's target schema, ER diagram and fill scripts. Use them for
  structure and data, renamed per the mapping below.
- `3. migrace uzivatel/` – physicians and physicists become one `User` table with a `Role`.
- `4. doplneni db polozek/` – add `ExternalId` to `User`, `Site`, `Technique` and `Machine`; add
  `CtSimulationDate` to `Series`.
- Fix: in the provided schema the archived and deleted flags default to true; ours (`IsArchived`,
  `IsDeleted`) default to false.

Normalize further where it pays off:

- Workflow steps are **rows, not columns**: a step-definition table (order, responsible role, deadline
  rule) and a step-state table per series and course (status, assignee, due date, done at). A new step
  is then data, not a migration.
- Per-technique rules (planning days, verification required) live in lookup tables.
- Recreate the Access views as SQL views or query endpoints with the same meaning and the English names
  listed under Domain.

The Access database is `1. puvodni verze aplikace/Plánování radioterapie hackathon.accdb` (anonymized).
Write a repeatable Access → MSSQL migration and report row counts before and after.

### Naming: English only

Every table, column, enum, endpoint, DTO and identifier is in English. The customer's Czech names appear
only in this mapping, which the Access migration needs, and in file paths from the pack. UI labels stay Czech.

| Legacy (Access / customer scripts) | Ours |
| --- | --- |
| `Pacient` (`RodneCislo`, `Prijmeni`, `Jmeno`) | `Patient` (`BirthNumber`, `LastName`, `FirstName`) |
| `Serie` | `Series` |
| `Kurz` (`Naplanovano`, `Overeno`) | `Course` (`IsPlanned`, `IsVerified`) |
| `Lokalita` | `Site` |
| `Technika` (`PocetDnuPlanovani`, `VyzadujeOvereni`) | `Technique` (`PlanningDays`, `RequiresVerification`) |
| `Urychlovac` | `Machine` |
| `Lekar`, `Fyzik` → `Uzivatel` | `User` with `Role` |
| `FyzikStazeniID`, `StazenoDatumCas` | step `DataDownload`: assignee, completed at |
| `LekarKonturaceID`, `KonturaceDatumCas` | step `Contouring`: assignee, completed at |
| `FyzikPlanovaniID`, `PlanovaniDatumCas` | step `Planning`: assignee, completed at |
| `ZakresleniDatum`, `OVSDatum`, `ZahajeniDatum`, `CtSimDatum` | `Series.ContouringDate`, `RecordAndVerifyDate`, `StartDate`, `CtSimulationDate` |
| `Archivovano`, `Odstraneno` | `IsArchived`, `IsDeleted` |
| `ExternalID` | `ExternalId` |

### Schema constraints: strict where always true, tolerant where the old app allowed mistakes

The old app let users break rules the new schema would naturally enforce, and the migration must still
load all of that data. Design every constraint with that in mind:

- **Hard database constraints** only for what is always true: foreign keys, a unique birth number per
  patient, numbers ≥ 1, valid enum values.
- **Business rules** (dates in order, a planner after contouring, every series has a course) are
  validation in the app: warnings and highlights, not constraint violations.
- **Legacy rows that break a rule** are migrated as they are and get a data-issue record (entity, rule,
  detail). Admins see them in a *Data issues* list and fix them deliberately; the migration never fixes
  them silently.

**Known case: numbering does not have to start at 1.** Store series and course numbers as integers
(`Series.Number`, `Course.Number`) and display the code (C1, C1.2) from them, never as a free-text name.

- A new series or course defaults to the next free number, starting at 1.
- A user can override it with any higher unused number, e.g. a series whose first course is C1.2.
  No gaps check.
- New data: `(SeriesId, Number)` and `(PatientId, Number)` are unique. Make the unique indexes
  **filtered** to rows without an open data issue, so legacy duplicates still load.
- Keep the original Access name in `LegacyCode` for migrated rows, so a mismatch stays visible instead of
  being rewritten.

What the customer's sample data already contains (116 series, 96 courses):

| Legacy pattern | Count | How the schema handles it |
| --- | --- | --- |
| Series numbered C2–C4 with no C1 for that patient | 12 series | Allowed: numbering may start above 1 |
| Same course number twice in one series (e.g. two C1.1) | 4 series | Migrated with a data issue; outside the filtered unique index |
| Course code doesn't match its series (C2.1 under C1) | 1 course | Migrated with a data issue; `LegacyCode` keeps "C2.1" |
| Series with no course yet | 26 series | Allowed: a course is added later |
| Start date set but no contouring date | 31 series | Allowed: shown as a highlight, not an error |

The migration ends with a report: rows read, rows written and data issues by rule.

### Event-driven, forward-only, auditable history

Do **not** build full event sourcing. Keep normal tables for current state **plus an append-only event
log written in the same transaction** as every change.

- An event records who, when, which entity, what changed (old → new) and an optional reason.
- Nothing in the log is ever updated or deleted; corrections are new compensating events.
- The series detail shows this history. Notifications, ARIA sync and time-between-steps statistics read from it.

## Required integrations

| Integration | What it must do | Source in the pack |
| --- | --- | --- |
| CT simulation intake (entry point) | The external CT simulation system calls our documented REST endpoint (see *Entry point: the CT simulation API*). CSV batches in a watched shared folder (`PatientId;LastName;FirstName;CourseId;CtSimDate`) are the fallback and land in the same intake queue. Show received patients for review; **nothing is created without a user's confirmation**. Existing patient → only a new series; existing series → never duplicated, shown to the user. Keep intake history (received at, source, request or batch id, result, error). Archive processed files, keep failed ones for retry. Re-sending is idempotent. | `5. pacienti z externich systemu/` |
| ARIA assignment notice | When the assignee of the `DataDownload`, `Contouring` or `Planning` step is set or changed, send: action, patient + course, worker id/name/role, time of action, time sent. REST or batch file; log every send. | `7. komunikace s externím systémem/` (ARIA reference guide, example client) |
| Email | Notify the next person when a step is handed over, and when a deadline is missed. | – |
| Machine dashboard LU1–LU5 | From `PatientActivity.csv` with the `ActivityNameENU` lookup, per machine and day (today ±2): treated patients, operating hours, interrupted, stereotactic, paediatric, new set-ups. | `6. pacienti LU/` (layout in `Dashboard.docx`) |

## Identity, roles and permissions

- Roles to start with: **Physician, Medical Physicist, Admin**.
- Permissions are a fixed list defined in code, e.g. `series.read`, `series.assign`, `step.complete`,
  `import.confirm`, `widgets.edit`, `roles.manage`, `archive.manage`.
- A role is a set of permissions; admins create roles and assign permissions in the UI.
- Every endpoint and MCP tool checks a **permission**, never a role name.
- **On-prem Microsoft Active Directory:** authenticate via LDAP bind, which is simpler in a Linux
  container than Windows/Kerberos login (that needs a keytab). Map AD groups to roles in config.
- Keep local accounts as a fallback so the demo works without AD.

## Wishlist

### REST API

Every resource available over REST, with an OpenAPI specification and an interactive API explorer
(Swagger or Scalar).

### Two MCP servers inside the monolith

Hosted with the official C# MCP SDK over Streamable HTTP.

| Server | Can do | Data exposure | Who may connect |
| --- | --- | --- | --- |
| Widget MCP | Create and edit dashboard widget *definitions* | None: never reads or returns patient data. Widgets reference a fixed list of allowed fields and metrics, never raw SQL; the browser fetches data with the logged-in user's permissions | Any model |
| App MCP | Read and change real data | Acts as the authenticated user with that user's permissions; every change goes into the event log | Approved models only |

### Widgets buildable via the Widget MCP

- Filterable, sortable table
- Charts: breakdown by machine, step, technique, site, physician or physicist
- Kanban by workflow step: dragging a card records a step event and is permission-checked
- Suggest more where the data fits, for example: deadline-risk list, time between steps (by technique
  and physicist), physicist workload heatmap, timeline of upcoming starts per machine, KPI tiles, the
  LU dashboard grid

### Classic table view (read-only)

Next to the kanban, keep a view that looks like the current Access main screen, so staff who know the
old system can find their way on day one. It shows the current state of records; it never changes them.

- Same layout as the Access app: one row per series with the columns staff know (birth number, last
  name, first name, downloaded by, physician, R&V date, start date, contouring date, planned by,
  archived, note), and the courses nested under each row (course, site, technique, machine, planned,
  verified). See `Obrazovky.pdf`.
- Same quick filters as the Access toolbar (`StartingWithin3Days`, `ReadyForPlanning`,
  `IncompleteRecords`, `ContouringOverdue`) and the same highlights: missing contouring date,
  contouring date without a planning physicist.
- **Read-only:** no inline editing, no workflow buttons. Clicking a row opens the series detail, where
  steps are completed with the normal permission checks and event log.
- Sort, filter and export to Excel, as in Access.
- Built from the same query endpoints as the other views; it is a presentation, not a second data path.
- A view switch (kanban / classic table) remembered per user, so people can move to the new views at
  their own pace.

### Voice agent in the UI (stretch)

A floating push-to-talk button. The user says e.g. *"Balogová has her contouring done, Physicist D. will
plan it"* and the agent visibly operates the UI: opens the series, completes the step, picks the physicist.

- Built on [ui-sdk](https://ui-sdk.dev) (React, `@ui-sdk/react/agent`: snapshot, act, query; optional
  WebMCP). It is a Vercel Labs beta.
- ui-sdk does not provide the widget, voice, navigation or highlighting; we build those.
- Speech via the browser's Web Speech API (cs-CZ).
- Nothing is saved without the user's confirmation; the agent acts with the user's own permissions.
- Decide whether the agent loop runs in the .NET monolith (Microsoft.Extensions.AI) or needs anything
  extra, and say what that costs.

## Non-functional requirements

- Anonymized demo data only. Treat patient data as GDPR-sensitive: none in logs, and none outside the
  App MCP and the API.
- Deployment documentation: compose up, environment variables, AD/LDAP config, SMTP, ARIA endpoint,
  import folder, backups.
- The repo starts empty apart from `docs/` and `CLAUDE.md`; `AGENTS.md` must be written for the .NET
  stack (commands, definition of done, where things go).

## What we want back from the brainstorm

1. Questions you need answered before planning, few and concrete.
2. The feature list ranked **Must (demo) / Should / Could / Won't (this weekend)**, each with an effort
   estimate in hours and its dependencies.
3. A split across **4 people** that lets us work in parallel from hour one: schema + migration,
   API + auth, frontend, integrations.
4. The normalized data model (tables, key columns, relations) and the shape of the event log.
5. Top risks (AD, MSSQL in Docker on Macs, Access migration, ARIA API), each with a fallback.
6. A 3-minute demo script that hits all five success criteria and ends on the strongest feature.

Be opinionated: recommend one option and say why, rather than listing alternatives.
