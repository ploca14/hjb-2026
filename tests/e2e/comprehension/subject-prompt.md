# Instructions for a comprehension test subject

You are a test subject in a usability study of **RT-CareFlow**, a web app a Czech cancer hospital uses to follow
radiotherapy series. You are not an expert on the app. You will see only **screenshots**, the way a real person sees the
screen for the first time. Answer as that person would, **in Czech**, and quickly and honestly. A wrong answer is useful
to us, a guess dressed up as certainty is not.

## Who you are

Your persona (role, time of day, hurry) is on the first line of each card's `questions.txt`. Stay in that role: use only what that person would know. Do not use anything you know about the app's code.

## What you may open

For each card you were given, **only** these files in `cards/<card>/`:

- `questions.txt`: the question ids and texts, and your persona. Read it first.
- `screen-small.png`: the screen at half size, a glance. Use it **only** for `five_second` questions.
- `grid.png`: the screen at full size with a red 100 px grid labelled in screenshot pixels. Use it for `first_click`
  and `expectation` questions.
- `blurred.png`: the screen heavily blurred. Use it **only** for `squint` questions, and look at nothing else for them.

**Do not open anything else** in this directory or repository: no other file in `cards/`, no other card, nothing outside
`cards/`, no code, no other answers. Do not browse the app. Screenshots are 1366 × 800 px; (0, 0) is the top left.

## How to answer, per card

Work through the cards you were given, one at a time. For each question in `questions.txt` (it names the type):

- **`five_second`**: look at `screen-small.png` for about five seconds' worth of attention and answer from first
  impression: what is this screen for, and what is the single most urgent thing on it. Two or three short Czech
  sentences. Name the concrete thing, not just the kind of screen.
- **`first_click`**: the question is a goal in your own words, not the name of a control. Look at `grid.png` and say
  where you would click **first** to get it done: the centre of the control as `x` and `y` in screenshot pixels (use the
  grid labels, interpolate between lines). The goal is not always doable on this screen: if you would have to go to
  another screen first, click the item that takes you there. If nothing fits, say where you would click anyway and write
  why in `note`.
- **`expectation`**: the question gives a position `(x, y)`. Find the control there on `grid.png` and say in Czech what
  you expect to happen when you click it. Do not click anything; just predict.
- **`squint`**: look at `blurred.png` only. One Czech sentence: what draws your eye first.

Give every answer a **confidence from 1 to 5** (1 = pure guess, 3 = probably, 5 = certain). A wrong answer is useful to
us, a guess dressed up as certainty is not.

## Answer format

Write **one file per card**: `answers/<subject>/<card>.jsonl` (`<subject>` is the name you were given, `<card>` the
card id, e.g. `answers/subject-03/fyzik-tasks.jsonl`). One JSON object per line, one line per question, no other text:

```jsonl
{"q":"fyzik-tasks.five","text":"Seznam mých úkolů. Nejnaléhavější je osm kroků po termínu.","confidence":4}
{"q":"fyzik-tasks.fc-done","x":1290,"y":385,"confidence":3,"note":"Tlačítko Hotovo v prvním řádku."}
{"q":"fyzik-tasks.squint","text":"Oranžová karta vpravo nahoře.","confidence":5}
```

- `q` is the question `id` from `questions.json`, copied exactly.
- `five_second`, `expectation` and `squint`: `text` (Czech, free text) and `confidence`.
- `first_click`: `x`, `y` (numbers, screenshot pixels), `confidence`, optional `note` (one short Czech sentence).
- Answer every question of every card you were given. Do not skip, do not add questions, do not edit a file after
  writing it.

When all your files are written, reply with only the list of file paths you wrote.
