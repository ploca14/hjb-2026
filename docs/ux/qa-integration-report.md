# QA re-walk of the combined UX stack

Question: are the findings of the persona walkthrough (`ux-walkthrough:docs/ux/walkthrough-findings.md`) gone once the UX PRs are combined, and do the PRs break each other?

Build under test: local branch `qa-integration` (not pushed) = `origin/main` @ `316494f` + the branches below, in the requested order.
Environment: DB `RtCareFlow_qa` (dropped and re-created before the e2e run and again before the browser walk), app on :5168, fake ARIA on :5145, `App__Today=2026-09-11`, 1366×800, Playwright (Chromium). Personas `fyzik`, `lekar`, `admin`.

## 1. Merge order and conflicts

| # | Branch (PR) | Result | Conflict | Resolution |
| --- | --- | --- | --- | --- |
| 1 | `e2e-ux-task-budgets` (#51) | fast-forward | – | – |
| 2 | `ux-role-landing` (#56) | **conflict** | `tests/e2e/ux/find-series.spec.ts` (#51 ⟷ #56): both rewrote the header comment of the same test; #51 looks the surname up from the API, #56 adds `page.goto('/')` because fyzik no longer starts on the overview | trivial: kept #51's comment block, kept #56's `goto('/')` |
| 3 | `ux-my-tasks-urgency` (#54) | clean | – | – |
| 4 | `epic-a-3-qa-state` (#61 → #62 → #64, incl. #55) | **conflict** | `web/src/features/detail/CoursesSection.tsx`, `NowCard.tsx`, `StepPanel.tsx` (content) and `web/src/features/detail/contours/ContoursDrawer.tsx` (modify/delete). Cause is **`origin/main` itself**: #47 removed the Kontury drawer and added `CourseEditDialog`, while #61–#64 still render `ContoursLink` and edit `ContoursDrawer`. Reproduced with `git merge-tree origin/main origin/vojta/epic-a-3-qa-state`, so it does not depend on the other UX PRs | resolved (judged obvious): took main's deletion of `ContoursDrawer.tsx`, dropped the `ContoursLink` blocks, kept the `DraftChip` lines and the `TechniquePicker` import, dropped the duplicate `ASSUMED_BREAST_SIDE` import (main already defines it locally). **The PR needs a real rebase onto main**, and its Kontury-approve scenario goes with it (see § 4) |
| 5 | `epic-b-1-data-day` (#59) | **conflict, skipped** | `web/src/features/dashboard/DashboardPage.tsx`, `DayControl.tsx`, `data.ts`. Also against **`origin/main`** (reproduced with `merge-tree`): main's Provoz date pickers (`lastSelectable`, `dashboardDay`, `browserToday`) overlap with #59's `defaultDay`/`workToday`/`appToday` | not trivial, two designs for the same "which day does Provoz open on" logic. Skipped, so nothing about #59 could be verified (§ 3) |
| 6 | `ux-hierarchy-wayfinding` (#63, incl. #60) | clean | – | – |
| 7 | `fix-steps-test-assertion` (#65) | clean | – | – |

What this means for the merge order: #51 → #56 only needs the one-comment fix. #61–#64 and #59 do not conflict with each other or with the other UX PRs; both conflict with main and must be rebased onto it, #59 by choosing one day-selection design. #54, #63 and #65 are safe in any order.

## 2. Checks on the integration branch (without #59)

```
dotnet build   → Build succeeded. 0 Warning(s) 0 Error(s)
dotnet test    → Passed! Failed: 0, Passed: 187, Skipped: 1, Total: 188
npm run build  → ✓ built in 502ms (chunk-size warning only)
npm run lint   → AI boundary guard: 662 files, no violations · check-agent-confirm: ok (116 files) · 5 oxlint warnings, 0 errors
npm run ux     → 26 passed, 2 failed (App__Today=2026-09-11, fresh DB)
demo-path.spec → 1 failed as is; passed (19.5 s) with one temporary line `await page.goto('/')` after login (reverted)
```

Failures, none of them app crashes:

| Test | Cause | Owner |
| --- | --- | --- |
| `demo-path.spec.ts` | line 79 expects the heading "Přehled sérií" right after login; with #56 fyzik lands on "Moje úkoly". The rest of the demo path (intake, hand-overs, ARIA, fail mode, views, admin) passes once the page is `/` | #56 (test needs `goto('/')`, like `find-series`) |
| `complete-from-contours-and-kanban.spec.ts` › "Schválit kontury…" | waits for the button "Schválit kontury"; the Kontury drawer no longer exists on main (#47) | #64: test and the contours code it covers must go |
| `complete-qa-other-holder.spec.ts` | `users.find(displayName === 'D-anonym David')` is undefined: in this legacy-import DB the user is "Doležal David". Fixture depends on a seed name | #61/#64; **not checked on its own branch**, so I cannot say whether it is a combination problem |

## 3. Findings × persona

Status: **fixed** · **partly** · **still there** · n/a (does not apply to that persona) · not walked (same code as another persona).
Images: `pr-assets` branch, `pr/67/<name>.png` (fz = fyzik, lk = lekar, ad = admin).

| # | Finding | fyzik | lekar | admin |
| --- | --- | --- | --- | --- |
| 1 | "Hotovo" hands over to nobody by default | **partly**: no silent "nobody" any more. The panel makes the hand-over a required choice ("– vyberte –", first option "Nikomu (vyřeším později)"), shows a warn box "Zahájení za 4 dny. … zatím nemá řešitele" and a "Po uložení: … → Adámková Markéta, termín 14. 9." line; the toast names the new assignee. But with no planner on the series and no earlier pick nothing is pre-filled, so it is 3 clicks, and "Dokončit" stays disabled until one is chosen. Pre-fill when a planner exists or for a repeat is covered by e2e only (`hand-over-planned`, `-repeat`, `-hotovo`, all green) | **partly**: same | n/a |
| 2 | Konturace Hotovo never asks for the Zakreslení date | n/a | **fixed**: "Zakresleno dne" (default today) is in the Hotovo dialog and in the detail's inline panel; after Dokončit the series shows "Zakreslení 11. 9. · dnes" and Plánování has the chosen planner | n/a |
| 3 | LU lead lands on an empty Provoz | not walked | not walked | **still there**: Provoz opens on "ne 29. 11. 2026" (the browser's real day, not `App__Today`, and a Sunday): all five tiles "Bez provozu", "Ten den žádný přístroj neozařoval.", no label, no jump to the last data day. This is #59's job and #59 conflicts (§ 1) |
| 4 | Ops lead has no morning landing | n/a | n/a | **still there**: admin lands on `/` ("Přehled sérií", "Moje 0"); nothing in #56 touches admin |
| 5 | Tile "Čeká na plánujícího 2" opens 47 rows; QA tile not clickable | n/a | n/a | **still there**: tile "2" → `/?f=IncompleteRecords` → "Nalezeno 58 z 96"; "K ověření (QA) 0" has no link (no `BUTTON`/`A` ancestor). Tiles "Nezakresleno včas", "Zahájení do 3 dnů" still match their filters |
| 6 | List says QA, detail says "QA nevyžaduje" | **fixed**: row chip "technika nezadána" (6 of 8 rows), warn dot on stepper "O"; detail says "QA zatím neurčeno: chybí technika" and the stepper "QA: čeká, QA nelze určit, doplňte techniku"; the word "nevyžaduje" is gone. Picking IMRT in the panel updates the consequence line to "Ověření (QA) → bez řešitele". QA stays visible in the stepper instead of being greyed | **fixed** (same detail view, "QA neurčeno" badge on the course) | n/a |
| 7 | "Hotovo" cut off at 1366 px | **still there**: button right edge 1383 px at viewport 1366, 1280 and 1100 (the table has a fixed minimum width; the page itself does not scroll). The screenshot shows "Ho…" | **not reproduced**: lekar's table is narrower, button fits (1233–1333) | n/a |
| 8 | Modal drafts vanish; duplicate "Upravit termíny" | **fixed**: typed 20.09.2026 in "Termíny série", left to Moje úkoly, came back: dialog shows "Rozepsáno před 1 min: vaše zadání je zpátky" with the value, chip "rozepsáno" in the Termíny card; one "Upravit termíny" button | **fixed**: half-filled completion panel (planner chosen) survives leaving to the list ("rozepsáno" chip on the row) and is restored on the detail | not walked |

Console: one 401 at login for every persona, nothing else. No horizontal page scroll at 1366/1280/1100 (`scrollWidth == innerWidth`), so no KPI row overflow.

### PR-specific claims

| Claim | Result |
| --- | --- |
| Role landing | fyzik → "Moje úkoly", lekar → "Moje konturace" ✔. admin → `/` (not covered by the PR, see finding 4) |
| R&V-today tile | fyzik: tile "Do R&V dnes a zítra 1 · zadat plán do R&V (OVS)" and the chip "R&V dnes" on the row ✔ (`rv-due-today` e2e green) |
| One-click hand-over, both places | list dialog and the detail's inline panel show the same panel ✔; the one-click case is only proven by e2e (`hand-over-planned`, `complete-planning-handoff`, `complete-contouring-with-date`: green). In the seed no series has a planner, so by hand I only saw the "choose" variant |
| Completion panel incl. Konturace date | ✔ lekar, both places (see finding 2) |
| Drafts after interruption | ✔ (finding 8; `draft-survives-interruption`, `dates-draft-stale` green) |
| QA state consistency | ✔ (finding 6; `qa-unknown-technique`, `qa-technique-save`, `complete-qa-not-required` green) |
| Provoz opens on a data day with its label | **not verifiable**: #59 not merged (conflict) |
| Calmer KPI tiles | not attributable to one PR. Observed: Provoz tiles are now flat tab-like cells with "Bez provozu"; Moje úkoly (fyzik) has two filled magenta tiles ("Po termínu 8" and "Do R&V dnes a zítra 1") plus one orange-bordered tile, which is not calm. Přehled sérií (admin) has one filled tile |
| "← Moje úkoly" back link | ✔ fyzik: "← Moje úkoly" (URL `?od=ukoly`); lekar: "← Moje konturace"; browser Back returns to the list |

## 4. New problems from the combination

1. **demo-path e2e is red** after #56 (fyzik no longer lands on the overview). One-line test fix; it is the "demo must work end to end" test, so it matters before the demo.
2. **#61–#64 cannot merge as they are**: the Kontury drawer is gone on main (#47); its approve scenario and the `ContoursLink` call sites have to be removed in the rebase.
3. **Provoz uses the browser clock**: with `App__Today` pinned, Provoz opens on the real day (here a Sunday with no data) while the rest of the app shows 11. 9. Main's date picker commit uses `browserToday`; #59 uses the server day. Whichever wins, they have to agree with the app clock.
4. The seed has no technique on almost every fyzik row, so nearly every Hotovo dialog opens with the red "technika nezadána" box and a disabled "Dokončit i tak" until a planner is picked. It is correct, but it makes the demo's first interaction look like an error; consider seeding techniques.
5. Findings 3, 4, 5 and 7 (fyzik) are still open; none of the PRs claims them except #59 (3).

## 5. Not done

- #59 untested (skipped, conflict). Provoz label/jump and Provoz day logic unverified.
- Not walked: admin's Moje úkoly, Provoz for fyzik/lekar (same page as admin), Mailpit e-mails, CT intake queue content.
- Browser steps were scripted Playwright, about 15 per persona, not the full 25.
- The failing `complete-qa-other-holder` was not run on its own branch.
