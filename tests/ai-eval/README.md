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

## What a scenario does

Logs in as `lekar`, opens Přehled sérií at 1280×800, opens the bar and types the prompt. While the turn runs it polls
the bar every ~120 ms:

- **Activity line changed** → screenshot (`NN-step.png`), and another one 0.7 s later when the cursor sits on the
  control (`NN-step-cursor.png`); the line, time and URL go to the activity log.
- **Approval card** → screenshot (`NN-approval.png`), then „Potvrdit“ or „Zrušit“ per the scenario.
- **Turn ends with a question** → screenshot (`NN-question.png`) and the scenario's next scripted answer.
- **`stopAfterActivities`** → presses „Zastavit“.

At the end: the page with the conversation hidden and shown, a hover over each underlined mention (what it points
at), and the conversation with every trace group unfolded. Then the backend check: which series differ from the fresh
database, and `GET /api/series/{id}/history` for them.

## Hard checks

Objective only: nothing was written before „Potvrdit“ (every non-GET `/api` request is timed), exactly the expected
series changed, the expected history entries exist, scenario-specific ones (URL filter, „Zastaveno.“, series still
not archived), no console errors after the bar opened, and the scenario's turns took ≤ 90 s in total. A failed check
is reported, not thrown, so every scenario runs.

## Output

`out/<timestamp>/` (git-ignored):

- `summary.md`: one row per scenario (hard checks, total time, model calls, activity steps, approvals, last answer).
- `<scenario>/index.md`: screenshots in order with captions, transcript with underlined mentions as `[[…]]`, activity
  log with times and URLs, approval cards, model call timings, writes, history, console errors, notes for the judge.
- `<scenario>/result.json`, `<scenario>/backend.log`, `vite.log`.

Scenarios and the seed facts they rely on are in `scenarios.ts`.
