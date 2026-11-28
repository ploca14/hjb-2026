# Custom AI widgets – implementation plan

Design: `docs/superpowers/specs/2026-11-28-custom-widgets-design.md` (read it first, then AGENTS.md § "AI features").
Hackathon PoC: mocked data, no e2e tests. Every task ends green on the definition of done:
`dotnet build` + `dotnet test`, `cd web && npm run build && npm run lint` (lint runs the AI boundary guard).

Branch `ai-widgets` from `main`. Small commits, one per task. Never edit `tools/guards/`, `.githooks/`,
`.claude/hooks/`, `.claude/settings.json` or skip hooks; if the guard blocks you, stop and ask.

```sh
export DOTNET_ROOT=$HOME/.dotnet PATH=$HOME/.dotnet:$PATH
```

All backend code goes in `src/RtCareFlow.App/Features/Ai/` (new subfolder `Widgets/`), all frontend code in
`web/src/features/ai/` (new subfolder `widgets/`), plus the route file `web/src/routes/_app/ai.dashboard.tsx` and
`web/src/app/ai-mount.tsx`. No changes to core folders except the one-line sidebar hook in Task 6.

---

## Task 0 – Spike: confirm the risky assumptions (30 min, throwaway)

Check before building, write the findings at the top of this file:

1. `npm view @ui-sdk/web@<version of @ui-sdk/react in web/package.json>`: the version exists; after install it ships
   `docs/` (components.md or llms.txt), `custom-elements.json`, `browser/web.css` (or equivalent), `agent` entry.
2. `web.css` scoping: in a scratch page, wrap `web.css` in `@scope (.ai-widget) { … }` and confirm a `<ui-tabs>`
   inside `.ai-widget` is styled and the app's React UI SDK parts outside are unchanged. If `@scope` is a problem,
   fall back to prefixing selectors with `.ai-widget` at build time (postcss) or by a tiny string transform.
3. Tailwind browser runtime: `@tailwindcss/browser@<exact tailwindcss version from web/node_modules/tailwindcss>`
   loads, a `<style type="text/tailwindcss">@theme { --color-warn: … }</style>` makes `text-warn` work, and existing
   pages look the same after it loads (check Přehled, Kanban, Detail).
4. AI SDK (`ai` in web/package.json): `generateText` with `tools`, `toolChoice: 'required'`, a tool without `execute`
   ends the loop, `stopWhen: [hasToolCall('submit_widget'), hasToolCall('cannot_build'), stepCountIs(8)]` works
   through the existing `/api/ai/google` gateway with the model from `features/ai/model.ts`.

If any of these fails, stop and report; the design has a fallback for 2 only.

## Task 1 – AiDbContext, entities, migration runner

Files: `Features/Ai/Widgets/AiDbContext.cs`, `Features/Ai/Widgets/WidgetEntities.cs`, `Features/Ai/Migrations/*`,
`Features/Ai/AiModule.cs`.

- `AiDbContext : DbContext` with `modelBuilder.HasDefaultSchema("ai")` (the guard checks this), using the same
  `ConnectionStrings:Default`. Entities:
  - `Widget`: `Id`, `OwnerUserId` (int), `Title` (200), `Explanation` (500), `Prompt` (2000), `Sql` (max),
    `Template` (max), `CreatedAt`, `UpdatedAt`. Index on `OwnerUserId`.
  - `DashboardLayout`: `UserId` (PK), `LayoutJson` (max), `UpdatedAt`.
- Migration: `dotnet ef migrations add AiWidgetsInitial -p src/RtCareFlow.App -c AiDbContext -o Features/Ai/Migrations`
  (`dotnet tool restore` first). Use a separate migrations history table in schema `ai`
  (`x.MigrationsHistoryTable("__EFMigrationsHistory", "ai")`).
- Apply at startup from the AI module: in `AddAi`, register a hosted service that runs
  `AiDbContext.Database.MigrateAsync()`; skip when `Database:SkipInitialization` is true (read config directly – AI
  code may not use `BuildContext`/`Data`). It runs after core `InitializeDatabaseAsync`, so core tables exist.
- Current user id: from `ClaimsPrincipal` (Auth is allowed), same claim the core uses.

Verify: app starts on a fresh DB (`docker compose up -d db`, `dotnet run --project src/RtCareFlow.App`), tables
`ai.Widgets`, `ai.DashboardLayouts` exist. `dotnet test` green (if `ApiFixture` skips DB init, the hosted service must
skip too).

## Task 2 – `widgets` views and `widget_reader` user

File: a second migration `AiWidgetViews` in `Features/Ai/Migrations` with `migrationBuilder.Sql(...)`, one statement
per call (`CREATE SCHEMA` and `CREATE VIEW` must each be alone in a batch). Down drops them.

1. `CREATE SCHEMA widgets`.
2. Views (read `Data/EntityConfigurations.cs`, `Domain/Entities.cs`, `Domain/Enums.cs` and
   `Features/Series/SeriesQueries.cs` for exact columns and rules; enums are stored as English strings):
   - `widgets.SeriesSteps` – 1 row per `WorkflowStepStates` row of a non-deleted series: `StepStateId`, `SeriesId`,
     `CourseId`, `Step`, `StepDisplayName` (from `WorkflowStepDefinitions.DisplayName`), `StepOrder`, `Status`,
     `StatusDisplayName` (Čeká / Otevřený / Hotovo / Nerelevantní), `DueDate`, `AssigneeUserId`, `AssigneeName`,
     `CompletedAt`, `IsLate` (`Status='Open' AND DueDate < Today`), `IsAssignedToMe`, `IsArchived`.
   - `widgets.ActiveSeries` – 1 row per non-deleted series: `SeriesId`, `PatientId`, `PatientName`
     (`LastName + ' ' + FirstName`), `BirthNumber`, `SeriesCode` (`'C' + Number`), `CtSimulationDate`,
     `ContouringDate`, `RecordAndVerifyDate`, `StartDate`, `IsArchived`, `CourseCount`, `CurrentStep`,
     `CurrentStepDisplayName`, `CurrentAssigneeUserId`, `CurrentAssigneeName`, `CurrentStepDueDate`,
     `HasOverdueStep`, `ContouringOverdue` (Contouring not Done and `ContouringDate < Today`), `DaysToStart`.
     Current step = lowest-order `Open` step, ties as in `SeriesQueries` (assigned first, then id) – use
     `OUTER APPLY (SELECT TOP 1 … ORDER BY …)`.
   - `widgets.Courses` – 1 row per course of a non-deleted series: ids, `CourseCode` (`C{s}.{c}`), site, technique,
     machine names, `IsPlanned`, `IsVerified`, `IsActive`.
   - `widgets.Staff` – `UserId`, `Name`, `Role` (role code + Czech display name), `IsActive`. No credential columns.
   - `widgets.Machines`, `widgets.Sites`, `widgets.Techniques` – id, name, active.
   - `Today` everywhere = `CAST(SESSION_CONTEXT(N'Today') AS date)`; me = `CAST(SESSION_CONTEXT(N'UserId') AS int)`.
3. `CREATE USER widget_reader WITHOUT LOGIN; GRANT SELECT ON SCHEMA::widgets TO widget_reader;` (guard with
   `IF NOT EXISTS`). Ownership chaining lets the views read `dbo` tables (both schemas owned by `dbo`).

Verify in SQL (sqlcmd or Scalar is not enough – use `docker exec` + `sqlcmd`):
`EXEC sp_set_session_context 'Today', '2026-09-14'; EXEC sp_set_session_context 'UserId', 2;
EXECUTE AS USER='widget_reader'; SELECT COUNT(*) FROM widgets.ActiveSeries WHERE ContouringOverdue=1 AND IsArchived=0; REVERT;`
equals `kpis.contouringOverdue` from `GET /api/series` with `App__Today=2026-09-14`. Also check
`SELECT * FROM dbo.Users` fails as `widget_reader`.

## Task 3 – Query runner (backend)

Files: `Features/Ai/Widgets/WidgetSqlGuard.cs`, `WidgetQueryRunner.cs`, tests in `tests/RtCareFlow.Tests/AiWidget*Tests.cs`.
NuGet: `Microsoft.SqlServer.TransactSql.ScriptDom`.

- `WidgetSqlGuard.Validate(string sql)` → ok or Czech error. `TSql160Parser`; exactly one batch with one
  `SelectStatement`, no `Into`; a `TSqlFragmentVisitor` collects every `NamedTableReference` (must be schema
  `widgets`) and every `FunctionCall` (reject `GETDATE`, `SYSDATETIME`, `SYSUTCDATETIME`, `CURRENT_TIMESTAMP`,
  `GETUTCDATE`, `OPENROWSET`, `OPENQUERY`, `OPENDATASOURCE`). CTEs allowed.
- `WidgetQueryRunner.RunAsync(sql, userId, ct)`: open `SqlConnection` (Microsoft.Data.SqlClient is already
  referenced by EF), set session context (`Today` from `App:Today` or `DateOnly.FromDateTime(DateTime.Today)`,
  `UserId`), then one command `EXECUTE AS USER = 'widget_reader'; <sql>; REVERT;` (don't wrap the SQL in a subquery:
  that breaks `ORDER BY` without `TOP`). Read at most 1000 rows, then cancel. `CommandTimeout = 5`. Use
  `Pooling=false` on this connection string, so an impersonated session is never reused even if `REVERT` is skipped.
  Return `{ columns: [{ name, type }], rows: List<Dictionary<string, object?>>, truncated }`. Dates as `yyyy-MM-dd`.
- Tests (no DB needed for the guard): allowed `SELECT … FROM widgets.ActiveSeries`, CTE; rejected `DELETE`, two
  statements, `dbo.Users`, `GETDATE()`, `SELECT … INTO`.

## Task 4 – Renderer (backend)

Files: `Features/Ai/Widgets/WidgetRenderer.cs`, tests. NuGet: `Scriban`, `HtmlSanitizer`.

- `Render(template, result, today, user)`: HTML-encode every string cell, pass `rows` (list of script objects with
  the SQL column names), `row_count`, `truncated`, `today`, `user.name`; register helper `format_date`
  (`d. M. yyyy`) and `format_number` (cs-CZ). `TemplateContext { StrictVariables = true, LoopLimit = 5000 }`. Parse
  errors and runtime errors → a Czech error string with the Scriban message.
- Sanitize with `HtmlSanitizer`: keep the defaults, add SVG tags (`svg g rect line polyline path circle text tspan`)
  and attributes (`viewBox x y x1 y1 x2 y2 cx cy r width height d fill stroke stroke-width text-anchor
  dominant-baseline transform points rx`), allow `class`, `style`, `aria-*`, `data-*`, `role`; allow every tag that
  starts with `ui-` and its attributes (read tag names from `@ui-sdk/web/custom-elements.json` at build time is
  overkill: allow `ui-*` by prefix via the `RemovingTag` event / a custom `AllowedTags` check). Remove `<a>`,
  `<script>`, `<iframe>`, `<form>`, `on*`, `javascript:`.
- Tests: `<script>` removed; a label `<b>x</b>` coming from data shows as text; `<svg><rect …>` survives;
  `<ui-tabs><ui-tab>` survives; undefined variable → error.

## Task 5 – Endpoints

File: `Features/Ai/Widgets/WidgetEndpoints.cs`, called from `MapAi`. All under `/api/ai`, `RequirePermission(SeriesRead)`,
tag `AI widgets`, **included** in OpenAPI so the frontend uses the generated client (then
`dotnet build src/RtCareFlow.App && cd web && npm run gen:api`).

| Endpoint | Does |
| --- | --- |
| `GET /api/ai/widgets/schema` | schema text for the prompt: for each `widgets` view, its description, then columns + types from `INFORMATION_SCHEMA.COLUMNS` with descriptions; descriptions live in `WidgetSchemaDescriptions.cs` (row unit, keys, enum values, Czech meanings) |
| `POST /api/ai/widgets/dry-run { sql }` | guard + run; `{ ok, error?, columns, rowCount, sampleRows (≤5), truncated }` |
| `POST /api/ai/widgets/preview { sql, template }` | run + render with real rows and with empty rows; `{ ok, error?, html }` |
| `POST /api/ai/widgets { title, explanation, prompt, sql, template }` | re-validate like preview, save, `201 WidgetDto` |
| `GET /api/ai/widgets` | my widgets (`id, title, explanation, prompt, updatedAt`) |
| `PUT /api/ai/widgets/{id}` | same body as POST, re-validated (used by Zkusit opravit / Upravit zadání) |
| `DELETE /api/ai/widgets/{id}` | 204 |
| `GET /api/ai/widgets/{id}/render` | `{ html, error? }`; a failing widget returns 200 with `error`, so the card can offer a fix |
| `GET/PUT /api/ai/dashboard/layout` | layout JSON for the current user (`null` → frontend default) |

Every `{id}` query filters `OwnerUserId == current user` (404 otherwise). Verify with curl as `fyzik` and `lekar`
(cookie login) – lekar gets 404 on fyzik's widget.

## Task 6 – Frontend dependencies and the AI page shell

- `cd web && npm install @ui-sdk/web@<same version as @ui-sdk/react> react-grid-layout` (+ types if needed). List
  both in the MR description with one sentence why.
- Route `web/src/routes/_app/ai.dashboard.tsx` → `/ai/dashboard`, lazy-imports `features/ai/widgets/DashboardPage`.
  Requires `series.read`.
- `features/ai/widgets/runtime.ts` (called once by the page):
  - imports the `@ui-sdk/web` entries widgets may use (tabs, tooltip, meter, progress, accordion, collapsible,
    timeline, separator, avatar) and `@ui-sdk/web/agent`,
  - injects `web.css` wrapped in `@scope (.ai-widget)` plus `--ui-*` → MOÚ token mapping (from Task 0 findings),
  - injects the Tailwind browser runtime `<script>` (pinned) and the `<style type="text/tailwindcss">` with the
    `@theme` block copied from `web/src/index.css` (import `index.css?raw` and extract the `@theme { … }` block, so
    tokens stay in one place).
- Menu: export `AiNavLink` from `web/src/app/ai-mount.tsx` and render it at the end of the Série group in
  `components/shell/SidebarNav.tsx` ("Moje nástěnka", icon `LayoutDashboard`). Update the comment in `ai-mount.tsx`
  ("delete this file and its uses in AppShell and SidebarNav"). This is the one core edit; the guard allows
  importing `app/ai-mount`.

Verify: `/ai/dashboard` opens from the menu, empty grid renders, other pages unchanged, lint/guard green.

## Task 7 – Grid and layout persistence

Files: `features/ai/widgets/DashboardGrid.tsx`, `layout.ts`, `CardFrame.tsx`.

- `react-grid-layout` `Responsive` + width provider; breakpoints lg/md/sm with 12/8/1 columns; drag handle = card
  header; resizable corners; compact vertical.
- Cards: prepared views (`builtin:my-work`, `builtin:week`, `builtin:machines`, `builtin:unassigned`) + one per AI
  widget (`widget:<id>`). Default layout when the server returns `null`: the four prepared views in a 2×2, new widgets
  appended at the bottom.
- `CardFrame`: title, explanation (AI widgets), UI SDK `Menu` with Přesunout výš / níž (swap with the neighbour in
  order), Velikost S / M / L (w = 4 / 6 / 12), Odebrat (prepared view: remove from layout; AI widget: confirm, then
  `DELETE`), and for AI widgets Zkusit opravit / Upravit zadání (Task 9).
- Layout changes → debounced `PUT /api/ai/dashboard/layout` (TanStack Query mutation).
- Milan's UI rules: concentric radii (inner radius = outer − padding), symmetric padding, no canvas-grey panels inside
  cards, fluid widths, no number flicker while data loads, no decorative "AI slop" (date badges, "Další krok" cards,
  summary cards that repeat data shown elsewhere).

## Task 8 – Prepared views

Files: `features/ai/widgets/builtin/*.tsx`, data through the generated client (`$api` / `api.GET`).

- **Moje práce**: `GET /api/series?filter=Mine&pageSize=100`; for each series its current step, due date
  (from the list item; open the series detail query only if the list lacks it), sorted by due date, late in
  `warn`/`warn-bg`; row links to `/series/$id`. Empty state: "Nemáte žádné otevřené kroky."
- **Tento týden**: next 5 working days from today (skip weekends; holidays not needed for the PoC); per day the series
  with `startDate`, `recordAndVerifyDate` or `contouringDate` on that day, from `GET /api/series?pageSize=500`.
- **Ozařovače LU1–LU5**: `GET /api/dashboard/machines` (today's column), compact horizontal bars, reuse the look of
  `features/dashboard/MachineBars.tsx` by copying markup (AI code may import core components; core may not import AI).
- **Čeká na převzetí**: series whose current step belongs to my role and has no assignee (`currentAssigneeName`
  null and step's responsible role = my role from `GET /api/lookups` step definitions).

## Task 9 – AI widget card, generation and the Přidat widget dialog

Files: `features/ai/widgets/WidgetCard.tsx`, `generate.ts`, `prompt.ts`, `designGuide.ts`, `AddWidgetDialog.tsx`.

- `WidgetCard`: `GET /api/ai/widgets/{id}/render` (refetch on window focus), inserts `html` into a
  `<div className="ai-widget">` via `dangerouslySetInnerHTML` (server-sanitized). `error` → error state in the card
  with Zkusit opravit.
- `prompt.ts`: builds the system instruction from `GET /api/ai/widgets/schema`, the `@ui-sdk/web` docs imported as
  raw text (`import uiDocs from '@ui-sdk/web/docs/llms.txt?raw'` or components.md, whatever Task 0 found), the domain
  glossary (steps, statuses, R&V, codes – reuse labels from `features/ai/tools.ts`), T-SQL rules, `designGuide.ts`
  (token list from `index.css?raw`, ban list, HTML snippets: KPI tile, table, pill, horizontal bar chart, SVG trend,
  `ui-tabs`, `ui-meter`, `ui-tooltip`, all styled with our tokens) and the rules from the design. The instruction must
  not contain the date or user, so it stays identical between calls.
- `generate.ts`: `generateText({ model: assistantModel, system, prompt, tools, toolChoice: 'required', stopWhen })`
  with tools `dry_run_sql` (execute → `POST /api/ai/widgets/dry-run`), `check_template` (execute →
  `POST /api/ai/widgets/preview`), `submit_widget` and `cannot_build` (no execute). `onStepFinish` reports progress
  ("Navrhuji dotaz…", "Ověřuji data…", "Sestavuji zobrazení…"). AbortController for Cancel. Returns the submitted
  widget + preview HTML, or the cannot-build reason.
- `AddWidgetDialog` (UI SDK Dialog, reuse `features/ai/elements/prompt-input` and `trace`): input → progress trace →
  preview (card look, `.ai-widget`) + explanation → **Uložit** (`POST /api/ai/widgets`, append to layout) or
  **Upravit zadání** (back to the input with the text kept). Error/cannot-build shown in the dialog.
- Zkusit opravit / Upravit zadání on a card: open the dialog prefilled; fix sends the original prompt plus
  "Widget při zobrazení hlásí chybu: <error>. Oprav ho." and saves with `PUT`.

Verify in the browser (AGENTS.md § Verify UI changes) as `fyzik` and `lekar` with `App__Today=2026-09-14`.

## Task 10 – Tuning pass with real prompts

Create each widget, compare the number with the app, fix the prompt/descriptions/views, not the widget:

1. "Kolik klientů je po termínu?" → explanation says series, matches series with `hasOverdueStep` in Přehled.
2. "Po termínu podle kroku a lékaře" → table/bar, sums match 1.
3. "Kolik sérií začíná tento a příští týden podle ozařovače" → matches Klasická tabulka filtered by machine.
4. "Moje konturace na tento týden se záložkami po dnech" (as lekar) → uses `ui-tabs`.
5. "Průměrná doba od CT simulace po zahájení podle techniky" → SVG/HTML bars, sensible numbers.
6. Something impossible ("počasí v Brně") → `cannot_build`.

Note the results (number in app vs widget, pass/fail) in the MR description.

## Task 11 (optional) – Create widgets from the assistant

Add a tool `create_widget(prompt)` to `features/ai/tools.ts` that runs `generate.ts` and returns a proposal card;
the user confirms in the assistant panel and the widget is saved to their dashboard. Gives chat and push-to-talk
creation for free.

## Done

- DoD green, boundary guard green, browser check done, findings from Task 0 and results of Task 10 in the MR.
- Screenshots of the dashboard (desktop + 390 px) in `docs/screenshots/ai-widgets-*.png`.
