# Comprehension test kit

Answers "what am I looking at, and where do I click?" for the key screens. Complements the click-budget harness in
`../ux/`. The test subjects are separate AI agents that see only a screenshot; the kit calls no LLM and needs no key.

| File | What it does |
| --- | --- |
| `capture.spec.ts` | Logs in as `fyzik`, `lekar`, `admin`, opens the screens (read-only) and writes, per card at 1366×800: `screen.png`, `screen-small.png` (50 %, five-second test), `grid.png` (first-click / expectation), `blurred.png` (squint) and `questions.txt` (the only text a subject sees). Also `key-boxes.json` (target boxes + labels) and `debug/<id>.png` (git-ignored; boxes drawn, ✗ = distractor). |
| `questions.json` | 80 Czech questions on 13 cards: `five_second`, `first_click` (goals in the persona's words; direct, navigation, distractor), `expectation`, `squint`. Question text only. |
| `key.json` | **The answer key** (required/optional rubric items, targets, distractors, what really happens). Subjects are never told it exists. |
| `subject-prompt.md` | Exactly what a test subject receives. |
| `score.mjs` | Lints the questions (label-stem overlap, navigation/distractor coverage), scores `answers/<subject>/<card>.jsonl`, writes `report.md` (incl. calibration, distractor choices, disagreements). |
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

## v2: why the questions changed
v1 scored 98–100 % with Haiku subjects: a ceiling effect. Causes and fixes: rubrics/targets sat next to the question text
(now `key.json`; subjects read only `cards/<id>/questions.txt`); every first-click question repeated the button's label
(now goals in the persona's words; `score.mjs` warns on a shared 5-letter stem); the answer was always on screen (each card
has a navigation question, the target is a sidebar item); no plausible wrong control (each card has distractor questions,
reported separately); loose rubrics (five-second needs one required fact, squint names the one intended element, misses are
listed with what dominated); no check of predicted behaviour (new `expectation` type, e.g. the "Bez předání" default);
too many cues (`screen-small.png` for the five-second test).
