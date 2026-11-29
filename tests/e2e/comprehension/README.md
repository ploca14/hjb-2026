# Comprehension test kit

Answers "what am I looking at, and where do I click?" for the key screens. Complements the click-budget harness in
`../ux/`. The test subjects are separate AI agents that see only a screenshot; the kit calls no LLM and needs no key.

| File | What it does |
| --- | --- |
| `capture.spec.ts` | Logs in as `fyzik`, `lekar`, `admin`, opens the screens (read-only) and writes `cards/<id>/{screen,grid,blurred}.png` + `targets.json` at 1366×800. `debug/<id>.png` (git-ignored) shows the target boxes. |
| `questions.json` | 60 questions on 13 cards (Czech): `five_second`, `first_click`, `squint`, with rubrics and target keys. |
| `subject-prompt.md` | Exactly what a test subject receives. |
| `score.mjs` | Scores `answers/<subject>/<card>.jsonl`, writes `report.md`. |
| `answers/_examples/` | Two synthetic answer sets (all correct, typical mistakes) that prove the scorer. |

```sh
# stack up (docker compose up --build, or dotnet run + web build), then:
cd tests/e2e
APP_URL=http://localhost:5195 npm run comprehension:capture   # regenerates cards/
npm run comprehension:score                                   # scores answers/* (not _examples), writes report.md
npm run comprehension:score -- --dir comprehension/answers/_examples --out comprehension/report-examples.md
```

The cards are committed fixtures. They depend on the seed (patient names in the questions), on `App__Today=2026-09-11`
(series dates) and on the screen as it is today: after a UI change, re-run capture and commit the new cards. Capture
fails loudly when a first row is not the patient named in `questions.json` or a target cannot be found. Provoz steps
back one working day from the real date, so its numbers show a day with data; that card changes with the calendar.
