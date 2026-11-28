# Vzorky diktování / Dictation samples

Nahrávky českých vět pro měření a zlepšování přesnosti přepisu řeči (diktování v asistentovi).
Czech test recordings for measuring and improving speech-to-text accuracy of the assistant's dictation.

## Jak nahrávat (CZ)

1. `node tests/ai-eval/dictation/recorder.mjs` (bez závislostí; port 5290, jiný přes `PORT=…`).
2. Otevřete <http://localhost:5290> v Chromu/Edgi a povolte mikrofon.
3. Vyplňte iniciály, prostředí (`ticho` / `ruch`) a mikrofon. „Zpracování mikrofonu“ nechte zapnuté (stejné jako v aplikaci),
   vypnout ho má smysl jen pro srovnávací sadu.
4. Nahrajte asi 30 vět (zhruba 10 minut): **mezerník** start/stop, **P** přehrát, **R** znovu, **Enter** uložit a další,
   **← →** jiná věta. Mluvte přirozeně, jako byste diktovali v práci.
5. Commitněte svou složku `samples/<iniciály>/`.

## How to record (EN)

1. `node tests/ai-eval/dictation/recorder.mjs` (no dependencies; port 5290, override with `PORT=…`). It listens on
   localhost only, because the browser allows the mic only in a secure context.
2. Open <http://localhost:5290> in Chrome/Edge and allow the mic.
3. Fill in initials, environment and mic. Leave "zpracování mikrofonu" on (production constraints); turn it off only for
   an A/B set without browser echo cancellation, noise suppression and auto gain.
4. Record about 30 phrases in ~10 minutes (keys above). The page warns about takes under 0.5 s or that look silent; it
   never trims anything.
5. Commit your `samples/<initials>/` folder.

## Files

- `phrases.json`: `[{ id, text, terms }]`. `s*` are the user prompts from `../scenarios.ts`, `h*` are hard cases (staff
  names, codes, dates, self-corrections, fillers). `terms` are words that must come out exactly.
- `samples/<speaker>/<phraseId>__<env>-<mic>-proc<on|off>__<n>.wav`: 16 kHz, mono, 16-bit PCM, captured with the same
  getUserMedia constraints and AudioWorklet resampler as `web/src/features/ai/elements/live-dictation.ts` (copied into
  `recorder.html`; keep them in sync). Mic values are ASCII in files: `notebook`, `sluchatka`, `jiny`.
- Next to each WAV a `.json`: `{ phraseId, reference, speaker, env, mic, processing, durationMs, recordedAt }`.

## Souhlas / Consent

Nahrávky jsou hlasy členů týmu, nahrané s jejich souhlasem, a obsahují jen anonymizovaný obsah z podkladů výzvy
(žádná skutečná data pacientů). The WAVs are the team's own voices, recorded with consent, and contain only anonymized
content from the challenge pack.
