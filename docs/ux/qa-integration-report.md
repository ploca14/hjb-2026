# QA re-walk of the combined UX stack

Two runs: **Run 2 (final)** on the rebased branches, **Run 1** on the first set (kept short, for history).
Screenshots: branch `pr-assets`, folder `pr/67/` (`run2-*` for the final run; fz = fyzik, lk = lekar, ad = admin).

## Run 2 (final)

Build under test: local `qa-integration-2` (not pushed) = `origin/main` @ `316494f` + the nine branches below. Environment: DB `RtCareFlow_qa` dropped before the e2e run and again before the browser walk, app :5168, fake ARIA :5145, `App__Today=2026-09-11`, 1366×800, scripted Playwright (about 15 steps per persona).

### Merge order and conflicts

The order from the brief works as is. Only the last branch conflicts.

| # | Branch (PR) | Result | Conflict and resolution |
| --- | --- | --- | --- |
| 1 | `fix-steps-test-assertion` (#65) | fast-forward | – |
| 2 | `e2e-ux-task-budgets` (#51) | clean | – |
| 3 | `ux-role-landing` (#56) | clean | – (run 1 conflicted in `find-series.spec.ts`; gone after the rebase) |
| 4 | `ux-my-tasks-urgency` (#54) | clean | – |
| 5 | `epic-a-3-qa-state` (#55 → #61 → #62 → #64) | clean | – (run 1 conflicted with main's Kontury removal; gone after the rebase) |
| 6 | `ai-completion-panel` (#66) | clean | – |
| 7 | `epic-b-1-data-day` (#59) | clean | – (run 1 conflicted with main's Provoz date pickers; gone after the rebase) |
| 8 | `ux-hierarchy-wayfinding` (#60 → #63) | clean | – |
| 9 | `ux-honest-tiles` (#68) | **2 conflicts** | (a) `tests/e2e/ux/find-series.spec.ts` (#51 ⟷ #68): #68 hard-codes "Holubová", #51 looks the surname up from the API. **#51 wins** (as agreed). (b) `web/src/features/my/MyTasksPage.tsx` (#64 ⟷ #68): imports (#64 `qaStripProps`, #68 `Tooltip`) and the column definitions of "Kroky" / "Další krok". Resolved by keeping both imports, #64's cell content (`qaStripProps`) and #68's widths (128 / 130 px). This resolution causes a visible defect, see "New problems" |

### Checks

```
dotnet build   → Build succeeded. 0 Warning(s) 0 Error(s)
dotnet test    → Passed! Failed: 0, Passed: 187, Skipped: 1, Total: 188
npm run build  → ✓ built in 404ms
npm run lint   → AI boundary guard: 664 files, no violations · check-agent-confirm: ok (116 files) · 0 errors
npm run ux     → run A: 31 passed (1.3 m) · run B on the same DB: 31 passed (1.4 m)   (App__Today=2026-09-11)
demo-path.spec → 1 passed (21.0 s), fake ARIA on :5145, no test change needed
AI evals (mocked model, fresh DB each):
  takeover.config.ts          → 4 passed
  write-gate.config.ts        → 6 passed
  playwright.mock.config.ts   → 10 passed   (robustness + roles)
```

Not run: the real-model AI scenarios (`eval.spec.ts`, needs a Gemini key); `dashboard-date.spec.ts` was not run separately.

### Findings × persona

Status: **fixed** · **partly** · **still there** · n/a (does not apply) · not walked.

| # | Finding | fyzik | lekar | admin |
| --- | --- | --- | --- | --- |
| 1 | "Hotovo" hands over to nobody | **partly**: unchanged from run 1. The hand-over is a required choice ("– vyberte –", first option "Nikomu (vyřeším později)"), with a warning, a "Po uložení: …" line and a toast naming the assignee; nothing is pre-filled when the series has no planner. Pre-fill for a planned or repeated hand-over is only proven by e2e (`hand-over-planned`, `-repeat`, `-hotovo`, green twice). `run2-fz-dialog.png` | **partly**: same | n/a |
| 2 | Zakreslení date not asked at Konturace | n/a | **fixed**: "Zakresleno dne" (default today) in the list dialog and the detail panel; afterwards "Zakreslení 11. 9. · dnes", planner set. `run2-lk-dialog.png`, `run2-lk-after-complete.png` | n/a |
| 3 | Provoz empty on the demo day | not walked | not walked | **fixed**: opens on "pá 4. 12. 2026" (last day with data), 214 patients and KPI tabs with deltas, banner "Pro dnešek (pá 11. 9.) nejsou data z ARIA. Ukazuji poslední den s daty: pá 4. 12." and a button "Zkusit dnešek" (goes to 11. 9., then offers "Zpět na poslední den s daty"). `run2-ad-dashboard.png`, `run2-ad-dashboard-today.png` |
| 4 | No morning landing for the ops lead | n/a | n/a | **changed after review**: admin lands on Přehled sérií (`/`), by owner decision (PR #56 head 394eb0f); Provoz is one click away in the menu |
| 5 | Tile counts do not match the list; QA tile dead | n/a | n/a | **fixed**: "Čeká na plánujícího 2" → `/?k=ceka-na-planujiciho` → "Nalezeno 2 z 96"; "K ověření (QA) 0" is now a button → "Nalezeno 0 z 96". `run2-ad-overview.png` |
| 6 | List says QA, detail says "QA nevyžaduje" | **fixed**: row chip "technika nezadána", warn dot on "O", detail "QA zatím neurčeno: chybí technika", stepper "QA: čeká, QA nelze určit, doplňte techniku" | **fixed** (same detail, "QA neurčeno" badge) | n/a |
| 7 | "Hotovo" cut off at 1366 px | **fixed**: the action is an icon button at x 1279–1321 (viewport 1366), aria-label "Hotovo Sýkorová C1"; no horizontal scroll. Side effect: no visible label any more. `run2-fz-landing.png` | **fixed** (was never clipped for lekar) | n/a |
| 8 | Drafts vanish; duplicate "Upravit termíny" | **fixed**: typed date restored in "Termíny série" with "Rozepsáno před 1 min: vaše zadání je zpátky.", one "Upravit termíny" button. `run2-fz-terminy-return.png` | **fixed**: half-filled completion panel survives leaving the page ("rozepsáno" chip on the row, planner restored) | not walked |
| N1 | Provoz opens on the browser's day, not the app clock | not walked | not walked | **fixed**: day comes from the server data (4. 12.), "Dnes" goes to the app's 11. 9. |
| N2 | Technique-missing dialog looks like an error | **partly**: wording is softer ("Vyberte techniku kurzu C1.1 … nebo krok dokončete i tak a doplňte ji později"), but there are still two pink warning boxes and a disabled "Dokončit i tak" until a hand-over choice is made. In the seed almost every fyzik row hits this | n/a | n/a |

Other claims seen in the browser: role landing (fyzik "Moje úkoly", lekar "Moje konturace", admin "Přehled sérií"); R&V-today tile "Do R&V dnes a zítra 1" and the "R&V dnes" chip; back links "← Moje úkoly" / "← Moje konturace" (`?od=ukoly`), browser Back returns to the list. Console: only the 401 at login. No horizontal page scroll at 1366.

### New problems from the combination

1. **"technika nezadána" chip is clipped** in the list ("technika nezadán|", visible in `run2-fz-landing.png`): #64's chip is wider than the 130 px "Další krok" column that #68 sets. Appears only when both are merged. Fix in the #68 rebase (widen the column or let the chip wrap or shorten to "bez techniky").
2. **Two filled magenta KPI tiles** on Moje úkoly ("Po termínu", "Do R&V dnes a zítra") next to the orange-bordered one: no overflow, but they compete. #54, #63 and #68 all touch tiles; no row overflow or duplicate tile found at 1366.
3. The Hotovo icon button has no visible text now; the AI/aria name is fine, but a physician has only a check-mark and a tooltip to go on.
4. Finding 1 and N2 remain the main demo friction: the first Hotovo dialog opens with warnings and a disabled button.

### Recommended merge order

Same order as the brief. After each merge, only the listed PRs need action.

| Merge | Then |
| --- | --- |
| #65, #51, #56, #54 | nothing to rebase |
| #55 → #61 → #62 → #64 | nothing, but **#68 must be rebased after this** (`MyTasksPage.tsx`) |
| #66 | nothing (AI evals pass on the combination) |
| #59 | nothing |
| #60 → #63 | nothing |
| #68 | rebase onto main after #51 and #64: take the dynamic lookup in `find-series.spec.ts`, merge the `MyTasksPage.tsx` imports/columns, and fix the clipped chip |

### Ready to merge?

| PR | Verdict |
| --- | --- |
| #65 | **Yes** |
| #51 | **Yes** |
| #56 | **Yes** (admin lands on Přehled sérií by owner decision, head 394eb0f; fyzik and lekar land on Moje úkoly) |
| #54 | **Yes** |
| #55 / #61 / #62 / #64 | **Yes** (clean on main, 31/31 e2e twice) |
| #66 | **Yes**, with the caveat that only the mocked evals ran |
| #59 | **Yes** (clean on main now; Provoz label and "Zkusit dnešek" verified) |
| #60 / #63 | **Yes** |
| #68 | **After a rebase**: two conflicts (#51, #64) and the clipped chip |

### Not verified (run 2)

Real-model AI scenarios; Mailpit e-mails; CT intake with data; admin's Moje úkoly; Provoz for fyzik/lekar (same page as admin); finding 1's pre-fill by hand (the seed has no planned series).

## Run 1 (history)

First set of branches (before the fixes), `origin/main` @ `316494f`, requested order. Merge: #51 fast-forward; #56 conflicted with #51 in `find-series.spec.ts` (trivial); #54 clean; #61–#64 conflicted with main (Kontury drawer removed by #47) in `CoursesSection`, `NowCard`, `StepPanel`, `ContoursDrawer`; #59 conflicted with main's Provoz date pickers (skipped); #63 and #65 clean. Checks: build and test green, 187 tests, `npm run ux` 26 of 28 passed, `demo-path` red (fyzik landing). Findings then: fixed 2, 6, 8; partly 1; still there 3, 4, 5, 7 (fyzik), plus Provoz on the browser day and the technique-error look. All of these are resolved or softened in run 2 above.
