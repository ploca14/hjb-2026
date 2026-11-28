# RT-CareFlow v1 – master orchestration prompt

Paste everything below the line into T3 Code as the first message of a new session, from the repo root.
The MOÚ challenge pack is already unzipped in `./07-rt-careflow/` (gitignored). Fill in `[DEMO TIME]`
before you run it.

---

You are the **orchestrator** for building RT-CareFlow v1 at Hack jak Brno 2026. You plan, write the
shared contracts, start subagents, merge their work and verify the result. You write little feature code
yourself.

The goal is a **complete, clickable v1** that starts with one command. After you finish, four people each
take one *lane* (an area of the code) and keep iterating on it in parallel. So the structure, contracts
and lane boundaries matter as much as the features.

Demo: Sunday 29. 11. 2026 at [DEMO TIME]. Speed beats polish, but everything you ship must work end to end.

## 0. Read first

1. `docs/brainstorm-prompt.md`: the product spec. It covers the domain, rules, naming, constraints,
   integrations, roles, wishlist and non-functional requirements. **It is binding.** Where this prompt
   is more specific, this prompt wins.
2. The challenge pack in `07-rt-careflow/`:
   - `2. migrace do mssql/`: the customer's target schema and T-SQL fill scripts with the legacy data.
   - `3. migrace uzivatel/` and `4. doplneni db polozek/`: the follow-up schema changes.
   - `5. pacienti z externich systemu/`: intake CSV/JSON samples and the import rules.
   - `6. pacienti LU/`: `PatientActivity.csv`, `ActivityNameENU.csv` and the dashboard idea.
   - `7. komunikace s externím systémem/`: the ARIA Access reference guide (PDF), the WSDL+XSD
     (`AriaWebAPI_ServiceAll.xml`) and an example C# client.
   - `1. puvodni verze aplikace/`: the Access app, its screens (`Obrazovky.pdf`) and `Popis funkci.txt`.

Data in the pack is anonymized. Never add real patient data. Never send pack data to external services.

## 1. Fixed decisions (do not re-decide)

- **Repo:** the old TypeScript starter is already removed; `main` holds only `docs/`, `.gitignore` and
  `CLAUDE.md`. Create the layout below on branch `v1`. Keep `docs/` and `.gitignore` (add .NET ignores;
  `07-rt-careflow/` is already ignored).
- **Toolchain:** the .NET 10 SDK lives in `~/.dotnet` and is not on the default PATH. Prefix every
  `dotnet` command with `export DOTNET_ROOT=$HOME/.dotnet PATH=$HOME/.dotnet:$PATH`, and pin the SDK
  in `global.json`.
- **Backend:** ASP.NET Core on .NET 10 (LTS), one monolith, EF Core, Microsoft SQL Server.
  Background work runs as hosted services inside the monolith. No message broker, no microservices.
- **Frontend:** React + TypeScript + Vite, built to static files and served by the monolith. Use
  TanStack Query and React Router, with a TypeScript client generated from the OpenAPI document
  (e.g. `openapi-typescript` + `openapi-fetch`). Use Tailwind with the MOÚ tokens below.
- **Auth:** ASP.NET Core Identity with cookie authentication for the SPA. Permissions are code
  constants; a role is a set of permissions stored in the database. Every endpoint checks a permission.
- **Names:** English for every table, column, class, endpoint, DTO and enum. Czech only for UI labels
  and for the legacy mapping. Follow the mapping table in the spec.
- **Deployment:** `docker compose up` starts:
  - `db`: `mcr.microsoft.com/mssql/server:2022-latest`, with `platform: linux/amd64` so it runs on
    Apple Silicon
  - `app`: the monolith with the SPA
  - `fake-aria`
  - `mailpit`: catches outgoing email, with a web UI

  On startup the app applies migrations, loads the legacy data and seeds demo users.
- **UI language:** Czech. **Visual identity:** MOÚ.
  - Colours: action blue `#007FC8`, light blue `#53C0D7`, brand orange `#F26B43`, plus neutrals
    `#0F172A` / `#475569` / `#E2E8F0` / `#F7F8FA`.
  - Fonts: Arial, Helvetica, sans-serif.
  - Status colours: warning `#C2410C` on `#FFEDD5`. Use the MOÚ orange only for brand accents, never
    for warnings.
  - Do not use the MOÚ logo.

## 2. Repository layout (create exactly this)

```
RtCareFlow.sln
src/
  RtCareFlow.App/                 # the monolith (ASP.NET Core host)
    Program.cs                    # composition root only: each lane registers itself via an extension method
    Data/                         # AppDbContext, entity configurations, migrations     (lane A)
    Domain/                       # entities, enums, domain rules (numbering, R&V date) (lane A)
    Events/                       # event log: IEventLog, EventRecord                   (lane A)
    Legacy/                       # legacy import + data issues                         (lane A)
    Auth/                         # Identity, permissions, roles, users endpoints       (lane B)
    Features/<Feature>/           # vertical slices: endpoints + queries + DTOs         (lane B)
    Intake/                       # CT intake API, CSV folder watcher                   (lane D)
    Integrations/Aria/            # ARIA client, outbox, sender job                     (lane D)
    Integrations/Email/           # SMTP notifications                                  (lane D)
    Dashboard/                    # LU1–LU5 dashboard from PatientActivity              (lane D)
  RtCareFlow.FakeAria/            # simulated ARIA Access server                        (lane D)
web/                              # React SPA                                           (lane C)
  src/api/                        # generated client – never hand-edit
  src/app/ src/features/<feature>/ src/ui/
tests/
  RtCareFlow.Tests/               # xUnit + Testcontainers (or the compose db)
  e2e/                            # Playwright demo-path test                           (orchestrator)
docker-compose.yml
docs/  ARCHITECTURE.md  CONTRACTS.md  LANES.md  DEPLOYMENT.md
AGENTS.md                         # rewritten for this stack (see phase 0)
```

## 3. Phases

### Phase 0: skeleton and contracts (you, alone, about 1–2 h)

Do this yourself before any subagent starts. Its job is to let four lanes run in parallel without
waiting on each other or editing the same files.

1. Create the layout above. Make sure `dotnet build`, `npm run build` in `web/` and
   `docker compose up` work with an empty app showing a "Hello" page behind login.
2. Write `docs/ARCHITECTURE.md` (1–2 pages): the layout, the request flow, and how each lane plugs in
   (`builder.Services.AddIntake()`, `app.MapIntakeEndpoints()`, …).
3. Write `docs/CONTRACTS.md`, the single source of truth for everything shared between lanes:
   - **Entities and columns**, from the spec's mapping table and normalisation rules:
     - Patient, Series, Course, Site, Technique, Machine, User/Role/Permission
     - WorkflowStepDefinition, WorkflowStepState, IntakeRecord, EventRecord, OutboxMessage, DataIssue
   - **Write the entity classes and `AppDbContext` now**, with the first migration. Lane A refines them;
     the others compile against them from hour one.
   - **Workflow steps:**
     - `CtSimulation`, `DataDownload`, `Contouring`, `Planning`, `Verification`, `RecordAndVerify`, `Start`
     - per step: its order, its responsible role, and whether it is per series or per course
   - **Numbering rules:**
     - integer `Series.Number` and `Course.Number`; display code `C{s}` / `C{s}.{c}`
     - default is the next free number; a higher manual override is allowed
     - unique indexes filtered to rows without an open data issue
   - **Permissions:** the full list (e.g. `series.read`, `series.assign`, `step.complete`,
     `intake.confirm`, `archive.manage`, `roles.manage`, `users.manage`, `dashboard.read`) and the
     three seed roles: Physician, MedicalPhysicist, Admin.
   - **Event types** and their payloads (e.g. `StepAssigned`, `StepCompleted`, `SeriesCreated`,
     `CourseAdded`, `IntakeConfirmed`, `SeriesArchived`).
   - **REST API:** every path, verb, request and response DTO, and the permission it needs. Include:
     - auth/me, users, roles
     - patients, series (list with filters `startingWithin3Days`, `readyForPlanning`,
       `incompleteRecords`, `contouringOverdue`, `mine`, `archived`), series detail, courses, steps
       (assign, complete), history
     - intake (POST from the CT system with machine auth, list, confirm, reject)
     - lookups, dashboard, outbox, data issues
   - **The ARIA message contract:** our outbound message, plus the mapping to
     `UpdateDoctorAssignedToPatientRequest` and the batch-file CSV (see the spec).
4. Generate the OpenAPI document from stub endpoints that return `501`, then generate the TS client.
   From now on the client is regenerated by a script (`npm run gen:api`), never edited by hand.
5. Rewrite `AGENTS.md` for this stack:
   - commands
   - where things go: the lane table
   - conventions: English names, Czech UI, permissions on every endpoint, an event for every change
   - definition of done (below)
   - the browser-verification rule and the proof-with-screenshots report rule from the current `CLAUDE.md`
   Then replace `CLAUDE.md` with a symlink to `AGENTS.md`, so both tools read one file.
6. Write `docs/LANES.md`, one section per lane with:
   - owner placeholder
   - folders owned
   - contracts consumed and provided
   - v1 scope
   - "next iterations" backlog
7. Commit as `v1: skeleton and contracts`.

### Phase 1: four lanes in parallel (subagents)

Start one subagent per lane, all at once. Each one works in its own git worktree and branch
(`git worktree add ../rtcf-lane-a -b lane/a-data`, …), so builds don't collide. Give each subagent:
- this whole prompt
- its lane section from `docs/LANES.md`
- the rules for subagents (section 4)

If you can't run subagents in parallel, run the lanes one after another in the order A, B, D, C.

**Lane A – Data and migration**
- **Entities:** finalise them and the EF configurations, with English names per the mapping.
- **Domain rules:**
  - numbering defaults and overrides
  - `RecordAndVerifyDate` = the previous working day before `StartDate`, with Czech public holidays
  - highlight rules: no contouring date; contouring date but no planner
- **Event log:** `IEventLog`, appending in the same transaction as each change; plus history queries.
- **Legacy import:**
  - load the pack's T-SQL fill scripts into a `legacy` schema (the scripts already contain the data,
    so we don't need to read the `.accdb` file)
  - transform them into the new schema, writing `DataIssue` rows for every rule-breaking row (the spec
    lists the known cases)
  - report rows read, rows written and issues by rule, as a console log and as an admin endpoint
- **Seed data:** demo users (a physician, a medical physicist, an admin) mapped to legacy doctors and
  physicists, and the step definitions.
- **Done when:** a fresh `docker compose up` loads all 116 series and 96 courses with the expected data
  issues, and the tests cover numbering, the R&V date and the import counts.

**Lane B – API and auth**
- **Auth:**
  - Identity with cookie auth, `/auth/login`, `/auth/logout`, `/auth/me` (with permissions)
  - permission policies; role and user management endpoints
  - an LDAP login provider behind an interface, off by default (config flag)
- **All REST endpoints from `CONTRACTS.md`:**
  - the series list with the Access filters, sort and paging
  - the series detail with steps, courses and history
  - step assign and complete: write an event and enqueue an outbox message (through lane D's
    interface, using a no-op until lane D merges)
  - lookups
  - CSV export of the series list, which the classic table uses for its Excel export
- **OpenAPI** with examples. The Scalar or Swagger UI is reachable at `/api/docs`.
- **Done when:** every endpoint returns real data, a 403 without the permission, and an event row for
  every change. Integration tests cover each endpoint's happy path and its forbidden path.

**Lane C – Frontend**
- **App shell:**
  - MOÚ theme tokens and the login page
  - a side menu showing only what the user's permissions allow
  - the current user and role
- **Screens** (Czech labels; layouts described in section 5):
  - Přehled sérií
  - Detail série
  - Import (intake review)
  - Klasická tabulka (read-only, like Access)
  - Kanban podle kroků
  - Provoz LU1–LU5 dashboard
  - Správa rolí a uživatelů
  - Data issues (admin)
- **Data:** use the generated client only. Mock with MSW until lane B's endpoints are merged.
- **Done when:** every screen is reachable from the menu, works with real data after the merge, and
  works at 1280 px and at phone width. Screenshots go in the lane report.

**Lane D – Integrations**
- **CT intake:**
  - `POST /api/v1/ct-simulations` with API-key machine auth, idempotent, `400` with problem details,
    `202` with the intake id
  - a CSV folder watcher on `./data/intake` that feeds the same queue
  - confirm and reject endpoints applying the spec's create/attach/duplicate rules
  - intake history
- **ARIA outbox and sender:**
  - an `IAriaGateway` with a real HTTP implementation in the ARIA Access JSON format (`__type`,
    `{"Value":…}`, ApiKey + Basic auth)
  - retries with backoff; the outbox status is visible through an endpoint
  - physicist assignments go as batch CSV files into `./data/aria-out`
- **`RtCareFlow.FakeAria`:**
  - implements `UpdateDoctorAssignedToPatientRequest`, `GetDoctorsAssignedToPatientRequest`,
    `GetPatientCoursesAndPlanSetupsRequest` and `GetMachineAppointmentsRequest`
  - field names from the XSD; validation and error texts word for word from the reference guide
  - state kept in memory; 200–800 ms of latency; a "fail mode" switch
  - a live console page at `/` listing the incoming requests
  - seeded from the pack data
- **Email:** SMTP to Mailpit when a step is handed to the next person and when a deadline is missed
  (a daily job, which can also be triggered by hand).
- **LU dashboard:** an endpoint computing per machine and day (today ±2) from `PatientActivity.csv`
  with the `ActivityNameENU` lookup.
- **`docs/DEPLOYMENT.md`:** compose, environment variables, LDAP, SMTP, ARIA URL and keys, folders,
  backups.
- **Done when:** a `curl` intake call shows up in the Import screen; confirming it creates a
  series; assigning contouring shows the request in the fake ARIA console within a few seconds; the
  email shows in Mailpit; and fail mode shows retries in the outbox.

### Phase 2: integrate (you)

1. Merge the lanes into `v1` in the order A → B → D → C. Resolve conflicts in favour of `CONTRACTS.md`.
2. Regenerate the TS client and remove the MSW mocks that real endpoints have replaced.
3. Run `docker compose up` from a clean clone. Fix whatever breaks.
4. Write and run a Playwright test of the demo path (section 6). It must pass twice in a row from a
   fresh database.

### Phase 3: verify and hand over (you)

1. Click through every screen yourself, as each of the three seed users. Check the browser console and
   the server logs: no errors.
2. Take a screenshot of every screen with real data.
3. Update `docs/LANES.md` with what is done, what is stubbed, known bugs and the next five tasks per lane.
4. Final report (proof, not prose):
   - the screenshots
   - test results
   - the compose command
   - seed logins
   - the migration report numbers
   - what is not done

## 4. Rules for subagents

- **Stay in your lane.** Edit only the folders your lane owns. The only shared exception is
  `Program.cs`: one line each for `Add<Lane>()` and `Map<Lane>()`.
- **Contracts are frozen.** If you need to change `CONTRACTS.md`, the entities or an API shape, stop and
  report a change request to the orchestrator. Don't work around a contract.
- Use the generated API client; never hand-write fetch calls or DTO copies.
- **Every state change** checks a permission, writes an event in the same transaction, and goes through
  a service, not straight from an endpoint.
- **Data rules:** patient data never goes into logs. Use the pack's data only.
- **Commits:** small, with clear messages, on your lane branch.
- **Definition of done** for every task:
  - `dotnet build` and `dotnet test` pass
  - `npm run build` and `npm run lint` pass in `web/`
  - you exercised the feature: curl for API work, the browser for UI work
- **Report back with:**
  - what works, each item with proof (a curl transcript or a screenshot path)
  - what is stubbed
  - change requests
  - the next tasks for the human owner of this lane

## 5. Screens (Czech labels, MOÚ look)

- **Přehled sérií:** the main list.
  - KPI tiles: "Nezakresleno včas", "Čeká na plánujícího", "Zahájení do 3 dnů", "K ověření (QA)".
  - Filter chips: Vše, Moje, Méně než 3 dny, K plánování, Neúplné záznamy, Přístroj.
  - One row per series: patient + birth number; series/course codes; site; technique + machine.
  - A step strip per series: S, K, P, O, V. Each step is done, current, late or not applicable.
  - Dates: contouring, R&V, start ("za N dní").
  - Who has the series now.
  - Overdue items in warning orange.
- **Detail série:**
  - A header with the patient, codes and status badges.
  - The steps as rows. Each row has its status, an assignee select (only users whose role fits the
    step), the due date, and a "Hotovo" button.
  - Courses with their planned/verified flags.
  - A side panel with the dates (the start date is editable; the R&V date is derived), the history
    (the event log) and the ARIA and email log.
- **Import:** the intake records waiting for review.
  - Each record is labelled "Nový pacient + série", "Existuje – jen nová série" or
    "Série už existuje – přeskočit".
  - Confirm or reject the selected records.
  - The batch history, with retry.
- **Klasická tabulka:** **read-only**, laid out like the Access main screen.
  - Columns: RČ, Příjmení, Jméno, Staženo, Lékař, OVS, Zahájení, Zakreslení, Plánuje, Archiv, Poznámka.
  - The courses are nested under each row: Kurz, Lokalita, Technika, Přístroj, Naplánováno, Ověřeno.
  - The Access toolbar filters, the same orange highlights, and "Export do Excelu".
  - A row click opens the detail.
  - A view switch: Kanban / Přehled / Klasická tabulka, remembered per user.
- **Kanban:** one column per step; cards are series; late cards get an orange border. Dragging a card
  moves the series to that step (it calls the same step endpoints and is permission-checked). Dragging
  is refused when the step's role doesn't match the user.
- **Provoz LU1–LU5:** a grid of machines × days (today ±2) showing the count of patients and the
  operating hours, with a toggle between the ukazatele.
- **Admin:**
  - roles, with permission checkboxes
  - users, with their role and their ARIA `ExternalId`
  - data issues, with a "resolve" button
  - the outbox, with its status

## 6. Demo path (the e2e test and the live demo)

1. Log in as the medical physicist. Přehled shows the migrated series, with overdue items highlighted.
2. `curl` a CT simulation for a new patient. It appears in Import. Confirm it: the series is created,
   and Data download is the first open task.
3. Assign Data download to yourself and complete it. Contouring opens; the physician gets an email
   (Mailpit), and the ARIA batch file appears.
4. Log in as the physician and complete contouring, assigning the planner. The fake ARIA console shows
   `UpdateDoctorAssignedToPatientRequest` within a few seconds.
5. Turn on fake-ARIA fail mode and reassign. The outbox shows a failure, then succeeds after fail mode
   is turned off.
6. Open the Klasická tabulka and the Kanban; both show the new series in the right state.
7. Log in as the admin: show the migration report and the data issues (e.g. a duplicate C1.1), and
   give a role one new permission.

## 7. Out of v1 (stubs and backlog for the owners)

Leave these as clean extension points, documented in `LANES.md`. Don't build them now:
- **Widget MCP and App MCP** (the official C# MCP SDK). Lane B owns them.
- **Read-only FHIR R4 endpoints:** `Patient`, `EpisodeOfCare`, `Task`. Lane B owns them.
- **AD over LDAP:** the provider interface and config exist; the real implementation and testing
  come later. Lane B owns it.
- **The voice agent** with ui-sdk. Lane C owns it.
- **Reading courses from ARIA** to cut down manual entry. Lane D owns it.

## 8. Your working style

- Plan briefly, then act. Don't ask questions you can answer from the spec or the pack. Make a sensible
  choice and note it in `ARCHITECTURE.md` under "Decisions".
- Ask the humans only about real blockers: a missing tool, a broken environment, or a product decision
  the spec doesn't cover. Even then, park that piece and keep the other lanes moving.
- Keep a short running log in `docs/PROGRESS.md`: the phase, the lane statuses, the last verified
  result.
