# RT-CareFlow – architecture

RT-CareFlow replaces MOÚ's Access app for tracking radiotherapy series (CT simulation → data download →
contouring → planning → QA → R&V → start). One ASP.NET Core monolith on .NET 10, one SQL Server database,
one React SPA served by the monolith. Background work runs as hosted services in the same process.
No broker, no microservices.

## Layout

```
RtCareFlow.sln
src/RtCareFlow.App/           the monolith
  Program.cs                  composition root only – one Add…/Map… line per lane module
  Data/                       AppDbContext, EF configurations, migrations, startup init + seed    lane A
  Domain/                     entities, enums, step definitions, IWorkflowService, calendar         lane A
  Events/                     IEventLog, EventTypes, ICurrentActor                                  lane A
  Legacy/                     legacy import, data issues, migration report                          lane A
  Auth/                       Identity, permissions, roles, users, login endpoints                  lane B
  Features/<Feature>/         vertical slices: endpoints + queries + DTOs                           lane B
  Intake/                     CT intake API, CSV folder watcher                                     lane D
  Integrations/               IWorkflowNotifier; Aria/ (client, outbox sender); Email/              lane D
  Dashboard/                  LU1–LU5 dashboard from PatientActivity.csv                            lane D
src/RtCareFlow.FakeAria/      simulated ARIA Access server                                          lane D
web/                          React SPA (Vite)                                                      lane C
  openapi.json                written by `dotnet build`; input of `npm run gen:api`
  src/api/                    generated TS types – never hand-edit
  src/app/                    shell: router, layout, auth, api client
  src/features/<feature>/     screens
  src/ui/                     shared components (MOÚ tokens in src/index.css)
tests/RtCareFlow.Tests/       xUnit (unit + integration against SQL Server)
tests/e2e/                    Playwright demo path                                                  orchestrator
docker-compose.yml            db, app, fake-aria, mailpit
```

## Request flow

```
Browser (SPA) ──cookie──▶ /api/* minimal-API endpoint
                            │ .RequirePermission("series.read")  → PermissionHandler → user's role permissions (DB)
                            ▼
                         feature service (lane B) ──▶ IWorkflowService (lane A: numbering, R&V date, statuses)
                            │                     ──▶ IEventLog.Append (same DbContext)
                            │                     ──▶ IWorkflowNotifier (lane D: adds OutboxMessage rows)
                            ▼
                         AppDbContext.SaveChangesAsync  → one transaction: state + event + outbox
                            ▼
              hosted services (lane D): outbox sender → fake ARIA (REST) / batch CSV / SMTP → Mailpit

CT system ──X-Api-Key──▶ POST /api/v1/ct-simulations ─▶ IntakeRecord (Pending) ─▶ user confirms ─▶ Patient + Series
CSV files in data/intake ─▶ folder watcher ─────────────▶ same IntakeRecord queue
```

Everything not under `/api`, `/openapi`, `/health` falls back to `index.html` (client-side routing).

## How a lane plugs in

Each lane exposes extension methods in its own folder and `Program.cs` calls them once:

| Lane | Services | Endpoints |
| --- | --- | --- |
| A | `builder.Services.AddData(config)` (includes `AddLegacy()`), `await app.InitializeDatabaseAsync()` | `app.MapLegacyEndpoints()` |
| B | `AddAuth(config)`, `AddFeatures()` | `MapAuthEndpoints()`, `MapFeatureEndpoints()` |
| D | `AddIntake(config)`, `AddIntegrations(config)`, `AddDashboard(config)` | `MapIntakeEndpoints()`, `MapIntegrationEndpoints()`, `MapDashboardEndpoints()` |

Those lines already exist. Lanes change only their own module files; `Program.cs` stays as it is unless a lane
needs a genuinely new module (then one line, reported to the orchestrator).

Cross-lane seams (all frozen in `docs/CONTRACTS.md`):
- `IWorkflowService` (A) – the only code that creates series/courses and changes step statuses or due dates.
- `IEventLog` (A) – append-only; called by whoever changes state.
- `IWorkflowNotifier` (D) – called by the step service (B); a no-op is registered until lane D replaces it.
- `ICurrentActor` (B implements for HTTP; `SystemActor` for jobs).
- The OpenAPI document → generated TS types (B/D produce, C consumes).

## Startup

`InitializeDatabaseAsync`: wait for SQL Server (retries ~90 s) → `Migrate()` → seed step definitions, the three
system roles and the demo users → `ILegacyImporter.ImportIfEmptyAsync()` (lane A loads the pack's T-SQL fill scripts
into a `legacy` schema and transforms them). Skipped when `dotnet build` generates `openapi.json`
(`BuildContext.IsOpenApiGeneration`) and when `Database:SkipInitialization=true` (tests).

## Decisions

- **One `Users` table for everyone.** Legacy physicians and physicists become `User` rows without a login
  (`UserName = null`); app users are the same table with Identity columns filled. Single role per user
  (`User.RoleId`) – enough for the three roles, and it maps 1:1 to the legacy `Uzivatel.Role`.
- **Our own `Role` + `RolePermission` tables, not Identity roles** (`IdentityUserContext`). Permissions are read from
  the database per request, so a role edit applies immediately without re-login.
- **Workflow steps are rows.** `WorkflowStepDefinition` (seeded from `Domain/WorkflowSteps.cs`) +
  `WorkflowStepState` per series (per course for Verification). Planning is per series because the legacy planner
  is per series and ARIA is told one planner; Verification is per course because QA depends on the technique.
- **"Late" is computed, not stored.** Due dates are stored on step states (recomputed on every change); lateness
  compares with `IAppClock.Today`, which is configurable because the pack data is from September 2026.
- **Event IDs need saved entities.** Domain methods save the entity, then append the event and save again; wrap
  multi-entity use cases (intake confirm) in `db.Database.BeginTransactionAsync()`. No EF retry strategy, so
  explicit transactions work.
- **Filtered unique indexes via a `HasOpenDataIssue` flag** on Series and Course instead of a join to `DataIssues`
  (SQL Server filtered indexes can't reference other tables).
- **OpenAPI at build time.** `Microsoft.Extensions.ApiDescription.Server` writes `web/openapi.json` on every
  `dotnet build`; `npm run gen:api` turns it into `web/src/api/schema.d.ts`. Both files are committed so the
  frontend builds without the backend. Integers are strict (`JsonNumberHandling.Strict`) so the schema says `integer`.
- **API explorer: Scalar at `/api/docs`.** .NET 10 has no Swagger UI built in; Scalar reads the same document.
- **TypeScript 5.9, not 7.** `openapi-typescript` needs the TS 5 compiler API.
- **Physicians → ARIA REST, physicists → ARIA batch file.** The challenge allows either; this shows both.
- **The pack stays out of git.** Compose mounts `./07-rt-careflow` read-only at `/pack`; the legacy importer and the
  dashboard read from there. A fresh clone needs the pack unzipped into that folder.
