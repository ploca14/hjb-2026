# Custom AI widgets – design

Status: approved by Milan 2026-11-28 (brainstorm; reviewed by Codex gpt-6.2-astra and Gemini 4 Neon). Plan:
`docs/superpowers/plans/2026-11-28-custom-widgets.md`.

**Hackathon proof of concept.** Data in the database is mocked. No production hardening, no e2e tests; the demo path
and its Playwright test are not a constraint. The definition of done in AGENTS.md (`dotnet build`/`test`,
`npm run build`/`lint` incl. the AI boundary guard) still applies.

## Intent

A user describes in Czech a view they want to see ("kolik klientů je po termínu", "po termínu podle kroku a lékaře",
anything more complex) and gets a widget on their dashboard that shows it, always with current data. Gemini builds
the widget. Input is a text field; the existing AI assistant (chat + push-to-talk) can call the same builder later.

The team wants this **as generic as possible**: no hand-written catalogue of widget types or metrics. The AI gets the
database schema and UI SDK's web components docs (like UI SDK's "Claude artifacts" guide,
https://ui-sdk.dev/docs/guides/claude-artifacts) and composes whatever is asked.

## AI boundary (AGENTS.md § "AI features")

This is an AI feature, so it lives entirely in `src/RtCareFlow.App/Features/Ai/` and `web/src/features/ai/`, plus
route files named `web/src/routes/**/ai*` and `web/src/app/ai-mount.tsx`. It uses its own `AiDbContext`
(`HasDefaultSchema("ai")`, own migrations), never `AppDbContext`, `IWorkflowService`, `IEventLog` or the
`Data/Domain/Events/…` namespaces. Frontend AI code reads core data through the generated client and writes only to
`/api/ai/*`. Gemini is reached through the existing gateway `/api/ai/google/…` (key in `Ai__ApiKey`). Deleting the
two AI folders, the `ai*` route file and `AddAi()/MapAi()` must still remove the whole feature.

## User flow

1. Every user has the **Dashboard** page at `/ai/dashboard` (menu item "Moje nástěnka"). The existing Provoz page
   stays at `/dashboard`.
2. The page is never empty: it starts with four prepared views (below); the user's own widgets sit in the same grid.
3. Cards can be **dragged to reorder, resized, and removed**. The layout is saved per user.
4. **Přidat widget** opens a dialog with a text input. Gemini builds the widget; the dialog shows progress, then a
   preview with one line saying what was counted ("Počet aktivních sérií s krokem po termínu, podle kroku"). The
   user saves it or rephrases.
5. Saved widgets render with fresh data every time the dashboard loads.
6. A widget is visible only to its creator. Widget content may use UI SDK's built-in interactive web components
   (tabs, tooltips, accordion, meter …); AI-written JavaScript is never allowed.

## Decided by the team

- Gemini gets the **DB schema** and writes SQL itself. No fixed list of metrics or widget types.
- The backend returns **finished HTML** that the frontend inserts. No iframe. No client-compiled code.
- Gemini's "skill" is the `@ui-sdk/web` docs; widget HTML uses `ui-*` web components; their built-in interactivity is
  allowed.
- Tailwind classes in widget HTML work through the Tailwind browser runtime from a CDN.
- Widgets may show patient names and birth numbers (mocked data). No measures against patient data in prompts.
- Owner-only widgets; prepared views so the page isn't empty; drag-and-drop, resize, custom order.

## Architecture

### Data: `widgets` schema of SQL views

Gemini sees views, not raw tables. The AI module's migration creates schema `widgets` with views over the core tables
(`Patients`, `Series`, `Courses`, `WorkflowStepStates`, `WorkflowStepDefinitions`, `Users`, `Machines`, `Sites`,
`Techniques`), designed so the obvious query gives the right number:

- Every view's description says what **one row** is ("1 řádek = 1 série", "1 řádek = 1 krok série", "1 řádek =
  1 kurz") and its keys, so joins don't double-count series.
- Deleted series are filtered out; archived stay with an explicit `IsArchived` ("active" = `IsArchived = 0`).
- `widgets.ActiveSeries`: one row per non-deleted series with patient name and birth number, code `C{n}`, dates,
  current step (lowest-order `Open` step) with its Czech name and assignee, `HasOverdueStep`, `ContouringOverdue`,
  `CourseCount`, `IsArchived`.
- `widgets.SeriesSteps`: one row per step state with Czech step and status names next to the English enum values,
  `DueDate`, assignee, `IsLate` (`Status = 'Open' AND DueDate < today`), `IsAssignedToMe`.
- `widgets.Courses`, `widgets.Staff` (id, name, role – no credentials), lookups.
- `today` and the current user come from `SESSION_CONTEXT(N'Today')` / `SESSION_CONTEXT(N'UserId')`, set before each
  query. `Today` = config `App:Today` or the real date (same rule as the core's `AppClock`, re-implemented because AI
  code may not use `Domain`).

The schema text for Gemini is generated from `INFORMATION_SCHEMA` for schema `widgets` plus descriptions kept in
the AI module, so a new view column is available to widgets with no other change.

### Running a query (backend, `Features/Ai/Widgets`)

- ScriptDom parse: exactly one `SELECT`, only `widgets.*` objects, no `GETDATE()`-style clock functions (use the
  `today` columns). Cheap, and keeps a demo query from changing data.
- Runs as DB user `widget_reader` (no login, `SELECT` on schema `widgets` only) via
  `EXECUTE AS USER = 'widget_reader'; …; REVERT;`, created by the AI migration.
- Timeout 5 s, at most 1000 rows.

### Rendering

`GET /api/ai/widgets/{id}/render` (owner only): session context → SQL → HTML-encode string values → Scriban template
(native syntax, `StrictVariables`) with `rows`, `today`, `user` → light sanitizing (strip `<script>`, `on*`,
`<iframe>`, `javascript:` URLs; keep SVG, `style`, `class` and `ui-*` elements) → HTML. The page inserts it into the
card body (`.ai-widget`); registered `ui-*` elements upgrade themselves.

### UI SDK web components and Tailwind

- `@ui-sdk/web` from npm, same version as `@ui-sdk/react`. The AI dashboard page imports the entries widgets may use,
  so the `ui-*` tags are defined only when AI UI is loaded. `@ui-sdk/web/agent` makes widget content visible to the
  assistant.
- `web.css` (default look) targets `data-slot` selectors that our React UI SDK parts may share, so it is scoped to
  `.ai-widget` (`@scope`), and `--ui-*` tokens are mapped to MOÚ tokens there. Verify the rest of the app is unchanged.
- The AI dashboard page injects the Tailwind browser runtime `<script>` (CDN, pinned to the app's Tailwind version)
  and a `<style type="text/tailwindcss">` block with our `@theme` tokens. Done by the page, not `index.html`, so core
  stays untouched. Check other pages look the same after visiting the dashboard.
- Charts and tables are not UI SDK components; they stay HTML/Tailwind/SVG.

### Generation (in the browser, like the existing assistant)

The browser runs the loop with the AI SDK (`ai` + `@ai-sdk/google`, model as in `features/ai/model.ts`) through the
gateway. Tools:

- `dry_run_sql(sql)` → `POST /api/ai/widgets/dry-run`: parse check + run; returns columns, types, row count and up to
  5 sample rows, or the error text.
- `check_template(sql, template)` → `POST /api/ai/widgets/preview`: runs the SQL, renders the template with real rows
  and with `rows = []`, returns errors or the rendered HTML.
- `submit_widget(title, sql, template, explanation)` – no execute; ends the loop.
- `cannot_build(reason)` – no execute; ends the loop.

`toolChoice: 'required'`, stop on `submit_widget`/`cannot_build` or after ~8 steps. The system instruction holds:
the generated schema text, domain glossary, T-SQL rules (`TOP` not `LIMIT`, `1/0`, decimal division, today from
`today` columns), the `@ui-sdk/web` docs (bundled as raw text from `node_modules`), our design guide (tokens + ban
list `red-*`, `orange-*`, `gray-*`…, overdue = `warn`; HTML snippets of KPI tile, table, pill, bar chart, SVG trend,
`ui-tabs`/`ui-meter`/`ui-tooltip`) and rules (one SELECT, no `<script>`/`on*`, Czech labels, handle empty results,
say what was counted, `cannot_build` rather than guess).

Saving (`POST /api/ai/widgets`) re-runs dry-run and preview on the submitted SQL and template on the server and
refuses invalid ones. **Zkusit opravit** reruns generation with the original prompt and the render error.

### Dashboard page (frontend)

- Route file `web/src/routes/_app/ai.dashboard.tsx` → `/ai/dashboard`; menu link exported from `app/ai-mount.tsx`
  and rendered by the sidebar.
- **Prepared views** (built-in React cards over the existing API, not AI widgets): **Moje práce** (my open steps by
  due date, late in `warn`, row opens series detail), **Tento týden** (next 5 working days: starts, R&V dates,
  contouring due), **Ozařovače LU1–LU5** (today's load from `GET /api/dashboard/machines`), **Čeká na převzetí**
  (open steps of my role without an assignee).
- **Grid**: `react-grid-layout` (drag + resize, responsive, one column on phones). Each card also has a UI SDK menu
  (Přesunout výš / níž, Velikost S / M / L, Odebrat, and Zkusit opravit / Upravit zadání for AI widgets) – the
  keyboard and assistant path.
- **Přidat widget** dialog (UI SDK Dialog): input, progress trace, preview + explanation, Uložit / Upravit zadání.

### Backend storage and endpoints

- `AiDbContext` (schema `ai`): `Widget` (`Id`, `OwnerUserId`, `Title`, `Explanation`, `Prompt`, `Sql`, `Template`,
  `CreatedAt`, `UpdatedAt`) and `DashboardLayout` (`UserId` key, `Layout` JSON: card id → x, y, w, h per breakpoint;
  prepared views have ids like `builtin:my-work`; a removed card is absent). Own migrations in `Features/Ai`, applied
  at startup by the AI module.
- Endpoints (logged in, `series.read`; `{id}` filtered by owner): `GET /api/ai/widgets/schema`,
  `POST /api/ai/widgets/dry-run`, `POST /api/ai/widgets/preview`, `POST /api/ai/widgets`, `GET /api/ai/widgets`,
  `PUT /api/ai/widgets/{id}`, `DELETE /api/ai/widgets/{id}`, `GET /api/ai/widgets/{id}/render`,
  `GET|PUT /api/ai/dashboard/layout`.
- No domain events, no new permission, `docs/CONTRACTS.md` untouched (AI endpoints are outside the core contract).

## Goals

- Any reasonable read-only view of the data can be described in Czech and appears as a widget that looks like the
  rest of the app; numbers match what the app shows for the same question; every widget says what it counted.
- The dashboard is useful before the user adds anything.

## Non-goals

- Sharing widgets, AI-written JavaScript, editing SQL/template by hand, widgets that change data, production
  hardening, e2e tests. Creating widgets from the assistant chat/voice is a follow-up (optional last task).

## Anti-goals

- A widget that shows a believable but wrong number.
- An AI-written query that can change or delete data.
- AI code leaking into the core (the boundary guard must stay green).

## Calls made during design (not confirmed by the team)

- URL `/ai/dashboard` instead of `/dashboard` (boundary rule: AI routes are `routes/**/ai*`; Provoz keeps `/dashboard`).
- Generation loop in the browser with the AI SDK, like the existing assistant, instead of a .NET Gemini SDK.
- Views with documented row units, `ActiveSeries`, `IsLate`, `IsAssignedToMe` – the main guard against wrong numbers.
- ScriptDom single-SELECT check + `widget_reader` user kept even for the PoC.
- Tailwind runtime and `@ui-sdk/web` loaded by the AI page, not globally; `web.css` scoped to `.ai-widget`.
- Prepared views: Moje práce, Tento týden, Ozařovače LU1–LU5, Čeká na převzetí.
- `react-grid-layout` + UI SDK card menu; layout stored per user in the backend.

## Changes during implementation (2026-11-28)

- **Prepared views are ordinary widgets on the server** (`BuiltinWidgets.cs`: SQL + Scriban, same guard, runner and
  sanitizer). The frontend doesn't know the app's `App:Today`, the views do. They are Moje otevřené kroky, Čeká na
  převzetí, Příštích 7 dní (UI SDK tabs per day) and Po termínu podle kroku. Ozařovače LU1–LU5 is not one: ARIA machine
  data isn't in the `widgets` views (Provoz LU1–LU5 covers it).
- **Links to a series detail are allowed** in widget HTML (`href="/series/{id}"` only, checked by the sanitizer's URL
  filter); the dashboard opens them in the router. Gemini is told to link patient names.
- **`web.css` lives in the `components` layer** inside `@scope (.ai-widget)`. The app declares `@layer ui-sdk` first,
  under Tailwind's Preflight, which reset the tabs' buttons. Checked: a series detail has identical computed styles with
  and without the widget runtime loaded (622 elements).
- **Gemini over-explored the data** (12 dry runs, no template). `prepareStep` now allows only template/submit after three
  working queries and forces `submit_widget` once a template passes; the prompt asks for the first query that answers.
- Grid breakpoints are container widths: lg ≥ 760 px (12 columns), md ≥ 480 px (6), below that one column.
- Removing a card only hides it; „Přidat widget“ lists hidden prepared views and saved widgets to put back (a saved
  widget can be deleted there).

### Grid and edit mode (2026-11-28, Milan)

- The page is a fixed grid: 12 columns on desktop (6 on a narrow screen, 1 on a phone), rows of 80 px, 16 px gaps. A card's size is whole cells (w × h); the smallest is 3 × 2, the tallest 10 rows, a new card 6 × 4.
- Cards move and resize only in edit mode („Upravit rozložení“). Edit mode shows the empty cells, each card's size (e.g. „6 × 5“), wiggles the cards a little, and lets the whole card be dragged (clicks inside don't open a series). The landing place shows in MOÚ orange while dragging; a ripple marks where the card landed. Reduced motion: no wiggle, the landing shows as a fading ring.
- „Hotovo“ saves the layout once, „Zrušit“ returns the layout from before. Adding or removing a card outside edit mode saves right away.
- Saved layouts carry `version: 2`. An older layout is replaced by the default, and the user's own widgets from it are added under the default cards.
- Deleting a saved widget from „Vrátit na nástěnku“ asks „Smazat natrvalo?“ first (it is a hard delete).
