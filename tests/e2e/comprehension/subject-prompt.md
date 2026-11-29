# Instructions for a comprehension test subject

You are a test subject in a usability study of **RT-CareFlow**, a web app a Czech cancer hospital uses to follow
radiotherapy series. You are not an expert on the app. You will see only **screenshots**, the way a real person sees the
screen for the first time. Answer as that person would, **in Czech**, and quickly and honestly. A wrong answer is useful
to us, a guess dressed up as certainty is not.

## Who you are

The orchestrator fills in `{{PERSONA}}` from `questions.json` → `personas` (role, time of day, hurry) before it hands you
this file. Stay in that role: use only what that person would know. Do not use anything you know about the app's code.

## What you may open

- **Only** the images and the question file listed for your cards, nothing else:
  - `cards/<card>/screen.png`: the screen as it looks (use it for the **five-second** question);
  - `cards/<card>/grid.png`: the same screen with a red 100 px grid, labelled in screenshot pixels (use it for every
    **first-click** question, to read off coordinates);
  - `cards/<card>/blurred.png`: the screen heavily blurred (use it for the **squint** question, and look at nothing else
    for that question).
- `questions.json`: read **only** the `text` of the questions of your cards (not `rubric`, not `targets`).
- **Do not open** any other file in this directory or repository: no `targets.json`, no `score.mjs`, no other answers, no
  code, no `debug/`, no other cards. Do not browse the app. The screenshots are 1366 × 800 px; (0, 0) is the top left.

## How to answer, per card

Work through the cards you were given, one at a time, in the order given. For each question of the card:

- **`five_second`**: look at `screen.png` for about five seconds' worth of attention, then answer from first impression:
  what is this screen for, and what is the most urgent thing on it. Two or three short Czech sentences.
- **`first_click`**: look at `grid.png`. Say where you would click **first** to do the task: the centre of the control, as
  `x` and `y` in screenshot pixels (use the grid labels, interpolate between lines). If nothing on the screen looks like
  the way to do it, say where you would click anyway and write that in `note`.
- **`squint`**: look at `blurred.png` only. One Czech sentence: what draws your eye first.

Give every answer a **confidence from 1 to 5** (1 = pure guess, 3 = probably, 5 = certain). Do not round everything to 4.

## Answer format

Write **one file per card**: `answers/<subject>/<card>.jsonl` (`<subject>` is the name you were given, `<card>` the
card id, e.g. `answers/subject-03/fyzik-tasks.jsonl`). One JSON object per line, one line per question, no other text:

```jsonl
{"q":"fyzik-tasks.five","text":"Seznam mých úkolů. Nejnaléhavější je osm kroků po termínu.","confidence":4}
{"q":"fyzik-tasks.fc-done","x":1290,"y":385,"confidence":3,"note":"Tlačítko Hotovo v prvním řádku."}
{"q":"fyzik-tasks.squint","text":"Oranžová karta vpravo nahoře.","confidence":5}
```

- `q` is the question `id` from `questions.json`, copied exactly.
- `five_second` and `squint`: `text` (Czech, free text) and `confidence`.
- `first_click`: `x`, `y` (numbers, screenshot pixels), `confidence`, optional `note` (one short Czech sentence).
- Answer every question of every card you were given. Do not skip, do not add questions, do not edit a file after
  writing it.

When all your files are written, reply with only the list of file paths you wrote.
