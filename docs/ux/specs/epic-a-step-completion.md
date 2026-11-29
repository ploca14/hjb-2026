# Epic A – Finishing a step moves the series forward

Status: proposal for review. Scope: UX and flow only; **no contract change** (§ 9). Author: design sub-agent, 2026-11-29.

Sources: [day-in-life](https://github.com/ploca14/hjb-2026/blob/origin/vojta/radiotherapy-day-in-life/docs/ux/day-in-life.md) (`docs/ux/day-in-life.md` on branch `vojta/radiotherapy-day-in-life`),
`docs/ux/walkthrough-findings.md` on branch `ux-walkthrough` (cited as **W#n**), PRs #51, #54, #55, #56, `docs/CONTRACTS.md` (§ 2 workflow, § 5 API),
legacy `Popis funkci.txt`.

## 1. Problem

A series stalls when a step is "done" but the next person or a date is missing. Today that is easy to do and hard to notice:

| # | Evidence | What goes wrong |
| --- | --- | --- |
| P1 | W#1 | "Hotovo" starts on **Bez předání**. Every next step shows "nepřiřazen"; filter "Bez dalšího řešitele" 9/9 (fyzik), 4/4 (lekar). Kuznetsov: Konturace done, Plánování due today, no owner, start in 3 days, nobody told. |
| P2 | W#2 | Konturace "Hotovo" never asks for the Zakreslení date. All 4 rows of "Moje konturace" say "chybí datum". The only fix is Detail → Upravit termíny → 12 fields. Legacy rule: no Zakreslení is highlighted; Planning's due date is derived from it (`ContouringDate` + `PlanningDays`), so planning gets no due date. |
| P3 | W#6 | List says next step is QA; detail says "QA nevyžaduje" while the stepper lists QA as pending. Cause: a course **without technique** reads as "not required" in the detail, but the server leaves QA `Open` (only `RequiresVerification = false` gives `NotApplicable`, `WorkflowService.Recalculate`). The UI invents a third state. |
| P4 | W#8 | Dialog drafts vanish after an interruption (physician is interrupted several times a day, day-in-life § 2). Two identical "Upravit termíny" buttons on the detail. |
| P5 | day-in-life top-5 #2 | "Marking Konturace done and naming the planner takes one action, and the planner is notified." Not met today. |

Already in flight, **this spec builds on it, does not redo it**: #55 pre-fills the next assignee (planned person → last handed to → only candidate; frontend only), #54 adds the "R&V dnes/zítra" tile, #56 lands people on Moje úkoly, #51 is the budget harness.

![Konturace Hotovo dialog today: no date, "Bez předání" preselected](https://github.com/ploca14/hjb-2026/blob/pr-assets/pr/PRNUM/lk-dialog.png?raw=true)

## 2. Jobs-to-be-done

| Role | When I finish my step… | I want to… | So that… |
| --- | --- | --- | --- |
| **Lékař** (Konturace) | between clinic visits, 1–2 min | say "contoured today" and who plans, in one dialog | the physicist can start now and the Zakreslení date is right without a trip to Upravit termíny |
| **Fyzik** (Plánování, QA, R&V) | after planning in Eclipse | confirm the plan and hand it to whoever does QA / OVS, or take it myself | the series never sits with nobody; a Monday start is not discovered on Friday 15:00 |
| **Fyzik** (QA) | opening a series | know unambiguously whether QA is needed | I don't verify what isn't required or skip what is |
| **LU lead / admin** | morning glance | see which series have no owner while the start is near | I can escalate before the machine slot is wasted (read-only; relies on the same warning, no new screen) |
| **Anyone** | interrupted mid-dialog | come back and find my input | I don't retype dates and choices |

## 3. The new flow

One component, **"Dokončit krok" panel**, replaces the separate list dialog (`my/CompleteTaskDialog`/`HandoverDialog`) and the detail `CompleteForm`. Same body everywhere (task list, detail, kanban drag-forward), so behaviour is identical. Fields come from the step type; the footer always shows the **consequence line**: what the series becomes ("Plánování → Ing. Novák, termín 14. 9.").

Common rules (all steps):
- **Next assignee** is always pre-filled by the #55 rule; if none applies, the select is *empty and required to decide*: the user must pick a person **or** explicitly "Nikomu (vyřeším později)". The latter is allowed but triggers the warning W-NOOWNER when the start is near. (Today's default of silently "Bez předání" is removed.)
- Only candidates whose role matches the next step's `ResponsibleRole` are offered (server rule, 409 otherwise).
- Primary button names the effect: "Dokončit Konturaci a předat Ing. Novákovi". Marked `data-agent-confirm` with series code, step, person.
- "Zahájení za N dnů" counts with `IAppClock.Today`; thresholds use **working days** (`IWorkingCalendar`) for the warnings below, shown to the user as calendar days ("za 3 dny").

### 3.1 Konturace (lékař) → Plánování (fyzik)

| Aspect | Behaviour |
| --- | --- |
| Asks for | (a) **Zakresleno dne**, a date, default **today** (editable, not in the future); (b) **Plánuje**, the planning physicist. |
| Pre-fills | Date = today (or the existing `ContouringDate` if already set and ≤ today). Planner = existing Planning assignee → last handed to → only candidate (#55). |
| Warns | **W-NOOWNER** (warn colour): "Zahájení za 3 dny, Plánování nemá řešitele." Shown when planner is empty and start ≤ 3 working days. Does not block. **W-TIGHT**: "Plánování potřebuje {PlanningDays} prac. dnů, do R&V zbývá {n}" when `ContouringDate` + `PlanningDays` > R&V date (the due date is capped to R&V, so the plan is already late by design). **W-DATE**: date earlier than CT simulation date → inline error, blocks (soft rule "dates in order"). |
| Dates | Series `ContouringDate` = chosen date. Server recomputes Planning `DueDate` = date + max `PlanningDays`, capped by R&V date. |
| Statuses | Konturace `Done`, Planning `Open` with the picked assignee, planner notified (e-mail + in-app, existing). |

### 3.2 Plánování (fyzik) → QA / R&V

| Aspect | Behaviour |
| --- | --- |
| Asks for | Next assignee (QA person if QA required, else R&V person). If **courses lack a technique**: one inline select per such course ("Technika pro C12.1"), required. |
| Pre-fills | Assignee by #55 rule. Technique: none (a guess here would be wrong in a medical context). |
| Warns | **W-NOOWNER** as above (next step name changes). **W-NOTECH**: "Kurz C12.1 nemá techniku. Bez ní není jasné, zda je QA potřeba." when the user chooses to skip the technique, with button "Dokončit i tak". **W-RV**: R&V date today or tomorrow and next step unowned. |
| Dates | None edited. Verification becomes `NotApplicable` or stays `Open` as soon as the course technique is saved (existing `PUT /api/courses/{id}` → `Recalculate`). |
| Statuses | Planning `Done`, `IsPlanned = true` on active courses. Next = QA `Open` per course, or `NotApplicable` → R&V `Open`. The consequence line states which ("QA se přeskočí, technika 3DCRT ho nevyžaduje → Zadání do R&V"). |

### 3.3 Ověření (QA, per course) → R&V

| Aspect | Behaviour |
| --- | --- |
| Asks for | Next assignee (R&V person). If several courses await QA, the panel lists them and completes **one course per confirm**; after confirming it shows "Zbývá QA: C12.2" and offers the next course in the same panel (no close and reopen). |
| Pre-fills | Assignee by #55 rule, favouring the QA person themself (a single physicist often does QA and OVS). |
| Warns | **W-OTHERCOURSE**: other courses still need QA, R&V stays pending. **W-RV**: R&V date today/tomorrow and no owner ("OVS je dnes!"). |
| Dates | None. |
| Statuses | Course `IsVerified = true`; R&V `Open` only when every course is done or not applicable (server rule). |

### 3.4 Other steps (brief)

- **Stažení dat:** no date; next assignee = Konturace physician (#55 rule); warns W-NOOWNER only.
- **R&V (OVS):** next = Zahájení, pre-filled with the person themself; warns if the R&V date is in the past ("OVS po termínu").
- **Zahájení:** closing step; no next assignee; the panel just confirms.

### 3.5 Warnings in one table

| Id | Trigger | Level | Blocks? |
| --- | --- | --- | --- |
| W-NOOWNER | Next step unowned **and** start ≤ 3 working days (or next step already late) | warn | no, needs a visible "Pokračovat bez řešitele" ack, which is the same primary button relabelled |
| W-TIGHT | Planning due date capped by R&V | warn | no |
| W-NOTECH | A course in the series has no technique | warn | no |
| W-RV | R&V date ≤ tomorrow and next step unowned | warn | no |
| W-OTHERCOURSE | Other courses still need QA | info | no |
| W-DATE | Zakreslení before CT date or in the future | error | yes (inline) |

Warnings use `warn`/`warn-bg` tokens only; error uses the error token.

## 4. Wireframes

Czech labels, 1366 px, dialog width ~480 px.

**4.1 Default (Konturace, everything pre-filled, one click):**
```
┌ Dokončit Konturaci · C115 · Kuznetsov Jana ────────────── ✕ ┐
│ Zakresleno dne      [ 11. 9. 2026  📅 ]   dnes              │
│ Dál plánuje         [ Ing. Novák            ▾ ]   plánovaný  │
│                                                              │
│ ▸ Po uložení: Plánování → Ing. Novák, termín 15. 9.          │
│   Zahájení 14. 9. · OVS 11. 9.                               │
│                                                              │
│                  [ Zrušit ]  [ Dokončit a předat Novákovi ]  │
└──────────────────────────────────────────────────────────────┘
```

**4.2 Warning (no planner, start close):**
```
┌ Dokončit Konturaci · C115 · Kuznetsov Jana ────────────── ✕ ┐
│ Zakresleno dne      [ 11. 9. 2026  📅 ]                      │
│ Dál plánuje         [ – vyberte –           ▾ ]              │
│                     ( ) Nikomu, vyřeším později              │
│ ┌ ⚠ ──────────────────────────────────────────────────────┐ │
│ │ Zahájení za 3 dny. Plánování zatím nemá řešitele.       │ │
│ │ Plánování potřebuje 3 prac. dny, do OVS zbývá 0.        │ │
│ └─────────────────────────────────────────────────────────┘ │
│                [ Zrušit ]  [ Dokončit bez řešitele ]         │
└──────────────────────────────────────────────────────────────┘
```
The primary button is disabled until a person or "Nikomu" is chosen. Choosing a person clears the warning and relabels the button.

**4.3 Conflict (someone completed or reopened the step meanwhile; server 409 `StepNotOpen` / 409 role):**
```
┌ Dokončit Konturaci · C115 ─────────────────────────────── ✕ ┐
│ ⚠ Krok už není otevřený. Konturaci dokončil MUDr. Svoboda    │
│   dnes v 9:41. Plánování je nyní u: Ing. Novák.              │
│                                                              │
│ Vaše zadání zůstalo zachováno:                               │
│   Zakresleno 11. 9. · Dál plánuje Ing. Novák                 │
│                                                              │
│          [ Zavřít ]  [ Otevřít sérii ]  [ Přepsat datum ]    │
└──────────────────────────────────────────────────────────────┘
```
"Přepsat datum" appears only when the typed date differs from the series' current `ContouringDate`; it saves just the date.

**4.4 Error (network/500; step done but date save failed, or nothing saved):**
```
┌ Dokončit Konturaci · C115 ─────────────────────────────── ✕ ┐
│ ✖ Krok je dokončen a Ing. Novák ho dostal, ale datum         │
│   zakreslení se neuložilo. [Zkusit znovu uložit datum]       │
│                                                              │
│ (variant, nothing saved:)                                    │
│ ✖ Nepodařilo se uložit. Nic se nezměnilo, zadání máte        │
│   zachované. [Zkusit znovu]                                  │
└──────────────────────────────────────────────────────────────┘
```

**4.5 Success toast + undo:** "Konturace C115 hotová → Plánování: Ing. Novák, termín 15. 9.  [Zpět]". "Zpět" calls the existing reopen within the session and asks for no reason when it is a self-undo (the reason is auto-filled "Vráceno hned po dokončení" so the contract rule "reason required" holds).

## 5. Interruption handling

- A draft holds `{ seriesId, stepKey, fields }` for the completion panel and for Upravit termíny. Stored in a zustand store persisted to `localStorage` under key `rtcf:draft:{userId}:{seriesId}:{stepKey}` (wrapped in try/catch; works without storage). Per user, so a shared workstation does not leak between logins.
- Created on first edit, **deleted on save success or explicit Zrušit**. Closing by Esc / backdrop click or navigating away **keeps** it.
- Re-entry: opening the same step on the same series restores the fields and shows a one-line note "Rozepsáno před 20 min [Zahodit]". Drafts older than **24 h** are dropped.
- Indicator: the task row / series detail shows a small "rozepsáno" chip so the user finds what they left. The chip is the only list change.
- Pre-fill never overwrites a draft; the draft wins. If the draft's date or assignee is no longer valid (assignee deactivated, step no longer open), the field is cleared with the conflict message of 4.3.
- No patient data in drafts beyond ids, dates and user ids (conventions: no names or birth numbers in client storage).
- Remove one of the two "Upravit termíny" buttons (keep the one in the stepper region), per W#8.

## 6. QA consistency

Single source of truth: a derived **QA state per series**, computed from the course steps already in the list item (no new API field):

| QA state | Rule | Task list / series list | Stepper (`StepStrip`) | Detail text |
| --- | --- | --- | --- | --- |
| **Required** | any Verification step `Open`/`Pending` and the course has a technique with `RequiresVerification` | "Ověření (QA)" as next step | O highlighted normally | "QA vyžadováno (technika IMRT)" |
| **Not required** | all Verification steps `NotApplicable` | next-step cell **skips** QA and shows the following step ("Zadání do R&V"); optional subdued tag "bez QA" | O shown in the `na` style, grey, struck through, tooltip "Technika 3DCRT QA nevyžaduje"; **never** pending | "QA nevyžaduje (technika 3DCRT)" |
| **Unknown** | a course has no technique | next-step cell shows QA with a **warn chip "technika nezadána"**; row not hidden | O shown pending with a warn dot, tooltip "QA nelze určit, doplňte techniku" | "QA zatím neurčeno: chybí technika" + button "Doplnit techniku" (opens the course edit) |

This fixes W#6 by never printing "nevyžaduje" for a missing technique. W-NOTECH in § 3.2 prevents the series from reaching QA in the Unknown state silently. "Not required" and "Unknown" use different words everywhere; `nextStepOf` already skips `NotApplicable`, so the list side only needs the chip.

## 7. Acceptance criteria

Given/When/Then, numbered. Roles per seed logins.

1. **Given** `lekar` opens "Dokončit Konturaci" for a series with no Zakreslení date, **when** the panel opens, **then** Zakresleno dne shows today's date and Dál plánuje is pre-filled by the #55 rule.
2. **Given** the panel from AC1, **when** the user clicks the primary button once, **then** Konturace is `Done`, `ContouringDate` equals the chosen date, Planning is `Open` with the planner as assignee, and the planner has an in-app notification and an e-mail.
3. **Given** a series with start in 3 working days and no planner can be pre-filled, **when** the panel opens, **then** the primary button is disabled, the warn banner W-NOOWNER shows, and choosing a person or "Nikomu" enables it.
4. **Given** the user picked "Nikomu" and confirmed, **when** the series list loads, **then** the series appears under the existing "Bez dalšího řešitele" filter and the toast says "Plánování nemá řešitele".
5. **Given** a Zakreslení date earlier than the CT simulation date or later than today, **when** the user tries to confirm, **then** an inline error blocks the save and nothing is sent.
6. **Given** Konturace date chosen so that `ContouringDate` + `PlanningDays` > R&V date, **when** the panel shows, **then** W-TIGHT shows with the real remaining days and does not block.
7. **Given** Planning is completed on a series with a course without technique, **when** the user confirms without choosing one, **then** W-NOTECH shows and the button reads "Dokončit i tak"; **when** they choose a technique, **then** the QA step becomes `NotApplicable` or `Open` per technique and the consequence line says which.
8. **Given** Planning completed with a technique that does not require QA, **when** the series list loads, **then** the next step is "Zadání do R&V", the stepper shows O as not applicable, and no row says "Ověření (QA)".
9. **Given** a course without technique, **when** the detail loads, **then** it says "QA zatím neurčeno: chybí technika" (never "nevyžaduje"), the task row has the warn chip "technika nezadána", and the stepper shows O pending with a warn dot.
10. **Given** a series with two courses awaiting QA, **when** the user completes QA for the first, **then** the panel stays open on the second ("Zbývá QA: C12.2") and R&V is not yet open.
11. **Given** the user typed a date and picked a person, **when** they close the panel with Esc, navigate away and return within 24 h, **then** the same fields are restored with "Rozepsáno před N min".
12. **Given** a saved draft, **when** the user completes the step or clicks Zrušit, **then** the draft is deleted and a later open shows pre-filled defaults.
13. **Given** another user completed the step while the panel was open, **when** the user confirms, **then** the 409 shows the conflict state with the typed values kept, and **no** date is written unless the user chooses "Přepsat datum".
14. **Given** the step completes but the date save fails, **when** the response arrives, **then** the panel shows the partial-success message with "Zkusit znovu uložit datum" and the step is **not** completed twice on retry.
15. **Given** a completion just succeeded, **when** the user clicks "Zpět" in the toast within 15 s, **then** the step is reopened with an automatic reason and the series is back to its previous state (assignee kept per contract).
16. **Given** the series detail, **when** it renders, **then** there is exactly one "Upravit termíny" button.
17. **Given** a user without `step.complete`, **when** they open a series, **then** no completion panel or button is shown (permission, not role name).

## 8. UX task budgets (`tests/e2e/ux/`, PR #51 harness)

Budget = measured value + 20 %, as in #51. Targets below are what the design should achieve; measure after implementation and write the rounded value into `budget(...)`. Baseline from #51/#55: hand-over = 5 clicks, 1 screen, KLM 8.7 s (before #55).

| Scenario (file) | Persona | Target clicks | Screens | Mutations | Notes |
| --- | --- | --- | --- | --- | --- |
| `complete-contouring-with-date` | lekar | **≤ 3** (open panel, confirm, optional date edit = +2 clicks) | 1 | 2 (complete + date PUT) | default path: date today, planner pre-filled. Baseline today: 5 clicks to hand over **plus** ~10 to set the date from Upravit termíny = ~15. |
| `complete-planning-handoff` | fyzik | ≤ 3 | 1 | 1 | next assignee pre-filled |
| `complete-qa-not-required` | fyzik | ≤ 3 | 1 | 1 | asserts next step cell shows R&V, stepper O is `na` |
| `complete-no-owner-warning` | lekar | ≤ 4 (open, pick "Nikomu", confirm warn button) | 1 | 1 | asserts the warning exists and the filter chip finds the series |
| `draft-survives-interruption` | lekar | ≤ 6 | ≤ 2 (leave to Moje úkoly and back) | 1 | untracked setup; measures the return path only |
| `complete-conflict` | fyzik | ≤ 4 | 1 | 0 net | second context completes first; asserts typed values kept |
| existing `hand-over-*` (#55) | | unchanged or better | | | must not regress |

Budget lines use `maxClicks`, `maxScreens`, `maxKlmSeconds` (target ≤ 8 s for the default path).

## 9. API impact

**Result: no contract change is needed.** What the existing endpoints already allow:

| Need | Existing call | Check |
| --- | --- | --- |
| Complete + assign the next person | `POST /api/steps/{id}/complete` with `nextAssigneeUserId` (one transaction, notifies) | § 2 rules, `step.complete` |
| Set the Zakreslení date | `PUT /api/series/{id}` (`UpdateSeriesRequest`), permission `series.edit`, **held by `Physician`** | physician can edit dates; verified in § 3 table |
| Candidates | `GET /api/lookups` assignable users with role | client filters by `ResponsibleRole` |
| Set technique | `PUT /api/courses/{id}` | `Recalculate` re-derives `NotApplicable` |
| Undo | `POST /api/steps/{id}/reopen` with `reason` | contract added 2026-11-28 |

Design consequences of the existing shapes (the two real risks):

1. **`PUT /api/series/{id}` writes every field it gets.** Omitted or `null` `startDate`, `ctSimulationDate`, `note` **clear** them (`SeriesService.UpdateSeriesAsync` uses `Set(...)` on all four). The client must therefore send the **current values from the freshest `SeriesDetailDto`**, which is the response of the `complete` call, not a cached one. Never send a partial body.
2. **Two calls are not atomic.** Order: **complete first, then PUT the date.** The hand-off is the critical outcome and a failed date is recoverable (AC14, state 4.4); the reverse order could leave a date saved with the step still open and nobody informed. The date PUT carries `reason: "Zakresleno při dokončení Konturace"` for the history. The planner's e-mail is sent on the complete call, before the date exists; the Planning due date is recomputed by the PUT, which is invisible to the e-mail (it does not quote the due date today). If that proves wrong, see CR-1.

There is no optimistic concurrency token. The conflict state (4.3) relies on `complete` returning 409 when the step is no longer open; two simultaneous date edits remain last-write-wins (accepted for the demo).

### Change request CR-1 (optional, only if the demo shows the gap; **not requested now**)

- **What:** add optional `contouringDate` (`DateOnly?`) to `CompleteStepRequest`, honoured only for `Contouring` (else 400), applied inside the same `SaveChangesAsync` before `Recalculate`, with a `SeriesUpdated` change entry.
- **Why:** removes the partial-failure state and the second call, and Planning's due date is final when the planner is notified.
- **Cost:** DTO field + `StepService` + `docs/CONTRACTS.md` § 5 line + OpenAPI regen. Lane B.
- **Why not now:** the two-call design meets AC1–AC14 and needs no frozen-contract edit. Adopt only if QA of PR 1 shows failures or the notification must contain the due date.

## 10. Out of scope and implementation plan

**Out of scope:** changing step order, roles or permissions; auto-assigning by workload; new notification types or reminders ("planner idle for N hours"); bulk completion from the list; the LU lead's landing page (W#3, W#4) and the "Čeká na plánujícího" tile filter (W#5); button clipping at 1366 px (W#7); AI assistant behaviour (it will see the new panel through the normal controls; no AI code is touched); changing `Recalculate` or how `NotApplicable` is derived; Zahájení-date moves ("posunuta na…").

**Stacked PRs** (each one concern, each with its UX scenarios):

| PR | Base | Concern | Contents | Scenarios |
| --- | --- | --- | --- | --- |
| **A1** `feat(web): Unified completion panel with Zakreslení date` | `main` (after #55) | The panel and the Konturace date | One `CompletionPanel` replaces `CompleteTaskDialog`/`HandoverDialog`/detail `CompleteForm`; consequence line; required choice instead of silent "Bez předání"; Konturace date field (complete, then PUT with fresh values); W-NOOWNER, W-TIGHT, W-DATE; conflict and error states; undo toast. | `complete-contouring-with-date`, `complete-no-owner-warning`, `complete-planning-handoff`, `complete-conflict` |
| **A2** `feat(web): Keep dialog drafts per series` | A1 | Interruption | Draft store, restore note, "rozepsáno" chip, drop the duplicate "Upravit termíny" button; applies to the panel and DatesDialog. | `draft-survives-interruption` |
| **A3** `fix(web): Consistent QA state in lists, stepper and detail` | `main` (independent of A1/A2) | QA consistency | `qaState` helper, chips, stepper `na` style, detail texts, W-NOTECH and per-course technique select in the Planning panel (the only part touching A1's panel: land it after A1 or rebase). | `complete-qa-not-required`, `qa-unknown-technique` |

A1 and A3 can be built in parallel; A3's panel part is a small follow-up if A1 is not merged yet. All three are frontend-only. Each PR includes real-data screenshots and the `npm run ux` output for its scenarios.
