# AGENTS.md

RT-CareFlow – Hack jak Brno 2026 (healthcare, 27–29 Nov 2026) for Masarykův onkologický ústav. Replaces an Access
app that tracks radiotherapy series. Speed matters more than polish, but the demo must work end to end.

Read first: `docs/ARCHITECTURE.md` (layout, request flow), `docs/CONTRACTS.md` (entities, API, permissions,
events, ARIA – frozen), `docs/LANES.md` (who owns what), `docs/PROGRESS.md` (current state).

## Commands

The .NET 10 SDK is in `~/.dotnet` and not on the default PATH. Prefix every `dotnet` command:

```sh
export DOTNET_ROOT=$HOME/.dotnet PATH=$HOME/.dotnet:$PATH
```

| What | Command |
| --- | --- |
| Everything in Docker (the demo stack; plain `docker compose` would pick the production `compose.yml`) | `docker compose -f docker-compose.yml up --build` → app http://localhost:8080, fake ARIA :8090, Mailpit :8025 |
| Only the database (for local dev) | `docker compose -f docker-compose.yml up -d db mailpit` |
| Backend | `dotnet run --project src/RtCareFlow.App` → http://localhost:5080 (also serves the last `npm run build`) |
| Frontend dev server | `cd web && npm install && npm run dev` → http://localhost:5173 (proxies `/api` to :5080) |
| Build | `dotnet build` (also writes `web/openapi.json`) · `cd web && npm run build` |
| Regenerate the TS client | `dotnet build src/RtCareFlow.App && cd web && npm run gen:api` |
| Tests | `dotnet test` · `cd web && npm run lint` |
| New migration (lane A) | `dotnet tool restore && dotnet ef migrations add <Name> -p src/RtCareFlow.App -o Data/Migrations`, then `tools/db/gen-migrations-script.sh` and commit `deploy/sql/rtcareflow-migrations.sql` (CI fails when it is stale) |
| API explorer | http://localhost:5080/api/docs (dev) · http://localhost:8080/api/docs (demo compose); off in `compose.yml` unless `DOCS_ENABLED=true` |
| Demo-path e2e test | `cd tests/e2e && npm ci && npx playwright install chromium && ./run-fresh.sh` (resets the compose DB, runs twice); against a running stack: `npx playwright test` |
| UX e2e specs (`tests/e2e/ux`) | Need the demo stack with the pack's date pinned: `APP_TODAY=2026-09-11 docker compose -f docker-compose.yml up -d --build`, then `cd tests/e2e && npx playwright test ux --workers=1` (`APP_URL=…` for another port). Without the pin, several specs fail (the pack data is from September 2026). Last run with the pin (whole `tests/e2e`): 26 passed |
| Production stack | `compose.yml` + `.env` (from `.env.example`): `docker compose pull && docker compose up -d` pulls the image from `ghcr.io/ploca14/rtcareflow`; from a checkout `docker compose up -d --build`. Profiles in `COMPOSE_PROFILES`: `db` (SQL container), `whisper` (local dictation), `local-ai` (local LLM). Guide for hospital IT: `docs/NASAZENI.md`. The manually dispatched Release workflow publishes the image; `docker-compose.rpi.yml` is the arm64 demo (Raspberry Pi via Coolify) |
| Enable the git hooks (once per clone) | `git config core.hooksPath .githooks` |
| AI boundary guard | `node tools/guards/check-ai-boundary.mjs` (also runs in `npm run lint`, `dotnet test` and pre-commit) |

AI assistant in Docker: put `AI_API_KEY=<Gemini key>` in a git-ignored `.env` next to `docker-compose.yml` (or run
`AI_API_KEY=… docker compose -f docker-compose.yml up --build`); it is passed to the app as `Ai__ApiKey`. Without it everything works except
the assistant (its `/api/ai/*` endpoints answer 404 and no `ai`/`widgets` schema is created).

Seed logins (password `Demo123!`): `fyzik` (radiologický fyzik), `lekar` (lékař), `admin`.

**Several worktrees at once:** share one SQL Server and give each checkout its own database and ports:
`ConnectionStrings__Default="Server=localhost,1433;Database=RtCareFlow_<lane>;User Id=sa;Password=RtCareFlow!2026;TrustServerCertificate=True;Encrypt=False"`,
`ASPNETCORE_URLS=http://localhost:51<NN>` and `VITE_PORT=51<NN+50> VITE_API_TARGET=http://localhost:51<NN>`.
Two compose projects at once need distinct host ports (`APP_PORT`, `DB_PORT`, `ARIA_PORT`, `MAILPIT_PORT`, `MAILPIT_SMTP_PORT`) and a free subnet (`COMPOSE_SUBNET`, default `10.213.7.0/24`, e.g. `10.213.77.0/24`), plus `docker compose -f docker-compose.yml -p <name>`.
Lane ports: A 5110, B 5120, C 5130 (Vite 5180), D 5140 (fake ARIA 5145). Shared dev services from `docker compose -f docker-compose.yml up -d db mailpit`: SQL Server localhost:1433, Mailpit UI localhost:8025, SMTP localhost:1026.
The MOÚ challenge pack is committed in `07-rt-careflow/`, so every worktree has it.

## Where things go

| Area | Folder | Lane |
| --- | --- | --- |
| Entities, DbContext, migrations, numbering, R&V date, event log, legacy import, data issues | `src/RtCareFlow.App/{Data,Domain,Events,Legacy}` | A – Data |
| Login, permissions, roles, users, REST endpoints for patients/series/courses/steps/lookups | `src/RtCareFlow.App/{Auth,Features}` | B – API |
| React screens | `web/` | C – Frontend |
| CT intake, ARIA, e-mail + in-app notifications, LU dashboard, fake ARIA | `src/RtCareFlow.App/{Intake,Integrations,Dashboard}`, `src/RtCareFlow.FakeAria` | D – Integrations |
| Playwright demo test | `tests/e2e/` | orchestrator |

`Program.cs` is the composition root; each lane has its own `Add…()`/`Map…()` already wired.
Don't edit another lane's folder; ask its owner (or the orchestrator) instead.

## Conventions

- **English names** for every table, column, class, endpoint, DTO, enum and comment. **Czech** only for UI labels
  and the legacy mapping (`docs/CONTRACTS.md` § 1).
- **Permissions on every endpoint:** `.RequirePermission(Permissions.X)`; never check role names.
- **An event for every change:** state changes go through a service, append via `IEventLog` and save in the same
  `SaveChangesAsync`/transaction. The log is append-only.
- **Series/courses/steps change only through `IWorkflowService`** (numbering, R&V date, statuses, due dates).
- **Every control is a UI SDK component.** No plain `<button>`, `<input>`, `<textarea>`, `<select>`, `<a>` or router
  `<Link>` outside `web/src/components/` (oxlint `react/forbid-elements` fails the build). Use the kit: `Button`,
  `IconButton`, `ButtonLink` (a router link), `Select`, the UI SDK fields; `Tooltip interactive` for a button trigger.
  That is what lets screen readers and the agent bridge find every control by name.
- **Frontend uses the generated client** (`src/app/api.ts` over `src/api/schema.d.ts`); never hand-write fetch calls
  or DTO copies. Colours only from the MOÚ tokens in `web/src/index.css`; warnings use `warn`/`warn-bg`, never the
  brand orange.
- **Every control that saves gets `data-agent-confirm`** with a short Czech sentence, built from app state, saying
  what it does: `<Button type="submit" data-agent-confirm="Uloží nové datum zahájení.">` (a template string with the
  series code or person is better). In a confirm dialog
  mark the confirming button, not the trigger; a select that saves on change takes it as a prop (`ui/Select`). Why: the
  AI assistant shows that sentence on its approval card and never saves without the person (safe by default).
  `npm run lint` (`tools/lint/check-agent-confirm.mjs`) flags unmarked submit buttons and handlers that mutate; a
  harmless save (a view preference) gets a `agent-confirm-ok: <why>` comment on the line above instead.
- **Frontend is built on UI SDK** (`@ui-sdk/react`, beta). Everything interactive is a UI SDK component or a custom
  primitive built with `definePrimitive` from `@ui-sdk/core` (kanban board, data tables), because the AI assistant
  operates the app through UI SDK's agent bridge / WebMCP and sees nothing else. Before using it, follow the `ui-sdk`
  skill if installed and read `web/node_modules/@ui-sdk/react/docs/llms.txt` (for custom primitives search
  `docs/core.md` by heading). Routing: TanStack Router (`web/src/routes`), server state: TanStack Query, forms:
  TanStack Form + zod, UI state: zustand, motion: CSS transitions + Motion for React, icons: lucide-react.
- **No patient data in logs** (no birth numbers or names in log messages, e-mails, notifications or exceptions). Only the pack's
  anonymized data. The AI features may send it to the AI model provider through `/api/ai`; no other external
  services.
- **Contracts are frozen.** Need a change to `docs/CONTRACTS.md`, an entity or an API shape? Stop and raise a change
  request.

## AI features (demo-only, isolated)

The core app is built to ship to production. The AI features (voice/chat assistant, widget builder) are built only
for the demo and must be removable without touching the core. These rules are enforced by
`tools/guards/check-ai-boundary.mjs` (in `npm run lint`, `dotnet test` and the pre-commit hook) and, for Claude Code,
by the hook in `.claude/hooks/guard.mjs`.

- **AI code lives only in** `src/RtCareFlow.App/Features/Ai/` and `web/src/features/ai/`.
- **The core never depends on AI code.** The only references allowed outside those folders:
  `AddAi()` / `MapAi()` in `Program.cs`, `web/src/app/ai-mount.tsx`, and route files `web/src/routes/**/ai*`.
- **AI backend code never touches core internals:** no `AppDbContext`, `IWorkflowService`, `IEventLog` or the
  `Data/Domain/Events/Legacy/Intake/Integrations/Dashboard/Fhir` namespaces. If it stores anything (e.g. widgets), it
  uses its own DbContext with `HasDefaultSchema("ai")` and its own migrations in `Features/Ai/`.
- **AI frontend code never writes core data.** It reads through the generated client; its only own endpoint is
  `/api/ai/*`. A data change happens only when the user confirms a proposal, by calling the same core mutation a
  button would.
- **Writes during an agent turn need the person's approval**, enforced by the write gate in the API client
  (`web/src/app/writeGate.ts`, a generic policy hook; the AI registers its policy in `features/ai/write-gate.ts`
  only while a turn runs). A save goes out only inside a step the person approved on the card, or once the person
  has the page (takeover, guide mode); anything else is blocked in the browser and reported to the agent and the
  bar. Card names and `data-agent-confirm` marks decide what the card says, not whether a save is possible.
- **No runtime or core feature flag.** The only switches are build-time `VITE_AI` (read only in
  `web/src/app/ai-mount.tsx` and `web/src/routes/**/ai*`; unset = on, anything but `on` = no AI UI), `VITE_DICTATION` and
  `VITE_AI_IDLE_SECONDS` (read only inside `web/src/features/ai/`), and the backend's presence-of-config gating inside
  `Features/Ai` (`Ai:ApiKey` maps the Gemini proxy, live relay and widget endpoints and runs the widget DB setup;
  `Ai:TranscribeUrl` maps `/api/ai/transcribe`). Without them those endpoints answer 404 and no `ai`/`widgets` schema is
  created. The core never branches on any of them. Shipping without AI for good is still: delete the two AI folders and
  the `AddAi()`/`MapAi()` lines, nothing else.
- **No keys in the repo.** The provider key is only in the environment (`Ai__ApiKey`). The browser never gets it.
- **Never edit the guards or skip hooks** (`tools/guards/`, `.githooks/`, `.claude/hooks/`, `.claude/settings.json`,
  `tests/RtCareFlow.Tests/AiBoundaryGuardTests.cs`; no `--no-verify`). If a guard blocks you, stop and ask a human.

## Definition of done

1. `dotnet build` and `dotnet test` pass.
2. `npm run build` and `npm run lint` pass in `web/` (lint includes the AI boundary guard).
3. You exercised the feature: curl for API work, the browser for UI work (below).
4. Small commits with clear messages on your branch.

## Verify UI changes in the browser

Use your browser/preview tools (in T3 Code: the built-in preview); nobody reads the code, so this check is the review.

1. Start the app (`docker compose -f docker-compose.yml up`, or `dotnet run` + `npm run dev` in `web/`) on your worktree's port.
2. Click through what you changed, plus the home page, so you notice if you broke something else.
3. Check the browser console and the server output. Any error, blank page or stuck loader means you are not done.
4. Close the tab and stop the processes you started.

For API-only changes, calling the endpoint with curl is enough.

## Final report: proof, not code

The team does not read the code; your final message must **show** the work is done.

- **Screenshots** embedded inline as `![what it shows](/absolute/path.png)`: one per changed screen or state, with
  real data, not an empty state.
- **A recording for flows** (form submit, multi-step flow) via `preview_recording_start` / `preview_recording_stop`.
- **API changes:** the curl command and the relevant part of the response.
- **Checks**, one line: `dotnet build ✅ · dotnet test ✅ · npm run build ✅ · lint ✅ · console: no errors`.
- **What is not done or not verified**, stated plainly. Never claim something works that you did not see working.

Keep the prose short: what changed for the user, then the proof. No code or diffs unless asked.

## Releases

- In GitHub Actions, run **Release** on `main` with mode `normal`. Use **dry_run** to preview the version and notes.
  Real runs batch the merged PRs since the preceding release, update `compose.yml` and `CHANGELOG-<YEAR>.md`, and
  publish the `YEAR.MINOR.0` tag, images, and GitHub Release. The calendar uses Europe/Prague.
- For a production fix, create a branch from the tag you are patching, for example
  `git switch -c hotfix/2026.0.0 2026.0.0 && git push -u origin HEAD`. Merge the fix PRs into that branch.
  Run **Release** on that branch with mode `hotfix`. The workflow increments the last number, records the release
  on `main`, and opens or updates the PR bringing the fixes back to `main`. Use the new tag as the base of any
  subsequent fix on that release line.
- The `rtcareflow-release` app is the only bypass actor on the `main` ruleset. Set repository variable
  `RELEASE_APP_ID` and secret `RELEASE_APP_PRIVATE_KEY` for its installation. Once the tag is pushed, rerun only
  failed jobs if an image build or publication fails.

## Pull requests

Small PRs, one concern each; stack them when one needs another (base = the PR below it). Titles:
`<type>(<scope>): <Subject>` (types `feat|fix|docs|style|refactor|perf|test|build|ci|chore`).

The description follows `.github/pull_request_template.md` and the `pr-writing` skill (skip its section 1, the
"written by an AI" line): **problem → what changed → evidence → details → ELI5 → signature → changelog checklist**,
with exactly one box checked. The evidence is the same proof as the final report above: screenshots with real data,
a recording for flows, curl + response for API work, the real output of the checks, and what is not verified.

- **Images:** never commit them to a PR branch. Push them to the `pr-assets` branch (`pr/<number>/<name>.png`) and link
  `https://github.com/ploca14/hjb-2026/blob/pr-assets/pr/<number>/<name>.png?raw=true`.
- **No "Generated with…" footer.** End with the signature instead:
  `<sub>Model: Claude Opus 5.5 · Harness: Claude Code · Orchestrator: T3 Code</sub>` (your own model and tools; write
  `unknown` for a value you can't find, never guess).
