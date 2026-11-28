# AI assistant evaluation

A repeatable run of the demo AI assistant (`web/src/features/ai/`) through ~10 scripted scenarios. Each run writes a
folder of screenshots and transcripts that another model (or a person) judges afterwards. The harness itself checks
only objective things.

```sh
docker compose up -d db                       # SQL Server, if it isn't running
cd tests/ai-eval
AI_KEY_FILE=/path/to/gemini-key ./run.sh      # all scenarios, ~15 min, calls the real Gemini model
AI_KEY_FILE=… EVAL_ONLY=03-nagy-fyzik-d-potvrdit,10-zastavit-uprostred ./run.sh
```

`run.sh` builds the backend, starts Vite on `EVAL_WEB_PORT` (5220), runs `eval.spec.ts` and stops Vite. The spec owns
the backend on `EVAL_API_PORT` (5170): before every scenario it stops it, drops `EVAL_DB` (`RtCareFlow_eval`, the name
must end in `_eval`) and starts it again, so the app migrates, seeds and imports the legacy data from scratch. The key
is read from `AI_KEY_FILE` (or `Ai__ApiKey`) and is scrubbed from the saved backend logs.

### Several runs on one machine

Every port, the database and the output folder come from env vars, so runs can go side by side (one SQL Server):

| Variable | Default | What |
| --- | --- | --- |
| `EVAL_API_PORT` | `5170` | Backend the spec starts and restarts per scenario |
| `EVAL_WEB_PORT` | `5220` | Vite dev server `run.sh` starts (proxies `/api` to `EVAL_API_PORT`) |
| `EVAL_DB` | `RtCareFlow_eval` | Database dropped and recreated per scenario; must end in `_eval` plus an optional suffix (`RtCareFlow_eval2`) |
| `EVAL_STAMP` | current time | Output folder `out/<stamp>/` (and `test-results/<stamp>/`) |
| `EVAL_ONLY` | all | Comma-separated scenario ids |
| `EVAL_SKIP_BUILD` | – | `1` skips `dotnet build` (a second run in the same checkout while the first one runs) |
| `EVAL_DB_CONTAINER`, `EVAL_SA_PASSWORD` | `rtcareflow-db-1`, `RtCareFlow!2026` | Where `sqlcmd` drops the database |

```sh
EVAL_API_PORT=5180 EVAL_WEB_PORT=5230 EVAL_DB=RtCareFlow_eval2 AI_KEY_FILE=… ./run.sh
```

`run.sh` refuses to start if either port is taken. Two runs in different worktrees are independent; two in one
checkout share `src/RtCareFlow.App/bin`, so build once and start the second with `EVAL_SKIP_BUILD=1`.

## What a scenario does

Logs in as the scenario's `user` (`lekar` by default; `fyzik` and `admin` for the role scenarios 41–43), opens Přehled sérií at 1280×800 (or the scenario's `startPath`, e.g. `/series/70` in 16–18, which
check that the assistant goes straight back through the main menu instead of searching other pages), opens the bar and types the prompt. While the turn runs it polls
the bar every ~120 ms:

- **Activity line changed** → screenshot (`NN-step.png`), and another one 0.7 s later when the cursor sits on the
  control (`NN-step-cursor.png`); the line, time and URL go to the activity log.
- **Approval card** → screenshot (`NN-approval.png`), then „Potvrdit“ or „Zrušit“ per the scenario.
- **Turn ends with a question** → screenshot (`NN-question.png`) and the scenario's next scripted answer.
- **`stopAfterActivities`** → presses „Zastavit“.

At the end: the page with the conversation hidden and shown, a hover over each underlined mention (up to 12, all
answers; see "Soft metrics"), and the conversation with every trace group unfolded. Then the backend check: which series differ from the fresh
database, and `GET /api/series/{id}/history` for them.

## Hard checks

Objective only: nothing was written before „Potvrdit“ (every non-GET `/api` request is timed), exactly the expected
series changed, the expected history entries exist, scenario-specific ones (URL filter, „Zastaveno.“, series still
not archived), no console errors after the bar opened, and the scenario's turns took ≤ 90 s in total. A failed check
is reported, not thrown, so every scenario runs.

Scenario-specific checks (`checks` in `scenarios.ts`):

- **05 Kuznetsov:** no answer names anyone but K-anonym Aleš (the logged-in user, who owns Jana's Konturace) or
  D-anonym David for Jana's step. Names come from the app (`/api/lookups` users and the names on every series row).
  Before „Jana“ is chosen only clauses mentioning Jana count, so the question may name Dominik's owner.
- **07 Tuvshin:** the follow-ups are „Dana“, then „Ano, dokonči ho za něj.“; an answer before the approval card names
  F-anonym Igor (the step's owner), the card names „Tuvshin Dana“, the last answer says nothing was saved.

## Soft metrics (reported, never a failure)

- **Stray steps:** main-menu or tab picks the goal didn't need, read per act from the unfolded trace: a „Hlavní menu“
  pick other than Přehled sérií (and the pick back after such a detour); on a tab strip („Kroky série“
  toggles such as „Plánování : čeká“, „Série C1“ tabs, and the older „Podrobnosti série“, „Historie a integrace série“) every pick but the last, and the last too when it returns to the
  first (A→B→A). A scenario's `neededSteps` are never counted. Rules: `report.ts` → `straySteps`.
- **Mention targets:** every underlined mention is hovered; the harness finds the page element whose box matches the
  info ring and logs tag, role, name, size and how many controls/rows it holds, with a screenshot. Flagged ⚠️ when
  nothing is framed, or it frames a table/section/list/form, an area with more than 3 controls or rows, or something
  other than one control or row that is taller than 120 px (a KPI tile is fine). The flag is computed when the report is
  written (`report.ts` → `mentionFlag`). Scenario 12 exists to produce mentions.

## Output

`out/<timestamp>/` (git-ignored):

- `summary.md`: one row per scenario (hard checks, total time, model calls, activity steps, stray steps, mentions,
  approvals, changed series, last answer).
- `<scenario>/index.md`: screenshots in order with captions, transcript with underlined mentions as `[[…]]`, activity
  log with times and URLs, stray steps, mention targets, approval cards, model call timings, writes, history, console
  errors, notes for the judge.
- `<scenario>/result.json`, `<scenario>/backend.log`, `vite.log`.

Scenarios and the seed facts they rely on are in `scenarios.ts`. Every id and its number must be unique (`38-nagy-pridat-kurz`):
loading `scenarios.ts` throws on a clash, and `scenarios-mock.spec.ts` checks it with the mocked suites. Take the next
free number for a new scenario.

## "The user always wins" (mocked model)

`takeover.spec.ts` checks that using the page while the agent works stops it: a menu click, a select change, the
page's own „Potvrdit“ while an approval card waits (saved once, by the person), and that scrolling or moving the mouse
doesn't. The model is mocked (route interception of `/api/ai/google/**`), so it costs nothing and is deterministic.
It runs against a running stack; case 3 completes Konturace of series 70, so use a fresh database:

```sh
EVAL_WEB_PORT=5207 npx playwright test -c takeover.config.ts
```

## Mocked tests (no key, no credits)

`robustness.spec.ts` and `roles.spec.ts` answer every request to the AI gateway themselves (Playwright route
interception), so they check the bar, not the model: failures (402 credit, 429 quota / too many requests, 5xx, a
dropped connection, the Live dictation relay closing), „Zkusit znovu“, „Nová konverzace“, and a scripted model
driving the app as `fyzik` (Plánování → Ověření (QA)), `fyzik` vs. Konturace, and `admin` on Uživatelé (read-only
for the agent). They need a running stack on a **fresh** database (the fyzik test completes Plánování of series 52):

```sh
# backend on :5156 (fresh RtCareFlow_…_eval database) and Vite on :5206 proxying to it, then:
EVAL_WEB_PORT=5206 npx playwright test -c playwright.mock.config.ts
```

Screenshots go to `out/robustness/` and `out/roles/`. The fake microphone comes from Chromium's
`--use-fake-device-for-media-stream`.

## Nová série with a scripted model

`new-series.mock.spec.ts` drives „Nová série“ through the assistant with a scripted model: `/api/ai/google/**` is
answered by the tool calls a model would make (open the dialog, search and pick the patient, dates, course, „Založit
sérii“), and everything else is real (the bar, the UI SDK bridge, the approval card, the wizard, the backend on a fresh
`EVAL_DB`). It checks the bridge, that only „Založit sérii“ asks the person, the card, and what was or wasn't saved; it
says nothing about whether the real model follows the prompt (scenarios 36 and 37 do that).

```sh
Ai__ApiKey=none EVAL_DB=RtCareFlow_series_eval ./run.sh -c new-series.config.ts --repeat-each 2
```
