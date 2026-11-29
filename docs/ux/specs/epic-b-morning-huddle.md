# Epic B: The morning huddle

Status: proposal for review. Owner: product/design. Contracts stay frozen; § 8 lists the change requests this needs.
Source tags as in `day-in-life.md`: `[DIL]` = `docs/ux/day-in-life.md` (branch `vojta/radiotherapy-day-in-life`),
`[WT]` = `docs/ux/walkthrough-findings.md` (branch `ux-walkthrough`), `[LU]` = `07-rt-careflow/6. pacienti LU/`,
`[CODE]` = this repo at `b499d62`. `(H)` = a guess without a source, listed again in § 10.

## 1. Problem

The LU / operations lead opens the app at about 06:45, when the first treatments start `[DIL]`. Four questions decide
the day, and today no screen answers more than one of them:

| # | Question | Where it is answered today |
| --- | --- | --- |
| Q1 | What runs on LU1–LU5 today? | `/dashboard` (Provoz), if it has data for the day |
| Q2 | Where are the delays? | Nowhere. The API has no delay or gap figure (`MachineDayCellDto` has counts, hours, first start, last end) |
| Q3 | Which new patients start this week? | `/` with the chip „Méně než 3 dny“ (3 days, not a week), one row per series |
| Q4 | Which series are at risk of missing their start? | Nowhere as one list. The physicist reads plan, QA and OVS cells row by row |

Evidence:

- **Delays are the daily problem.** 36 % of treatments start more than 10 min late and 21 % more than 30 min `[DIL, CSV: computed]`.
  The lead "absorbs delays" all day, but the app cannot show them.
- **Mondays are the risky day.** 37 of 105 starts are on a Monday, 2 on a Friday. A Monday start needs R&V (OVS) on the
  Friday before `[DIL][CONTRACTS §1]`, so the risk is decided before the weekend.
- **LU4 looks like a morning-only machine** `[DIL §5 Q8]`. A glance should show a short operating window as a fact, not as an
  alarm.
- **The Provoz screen is empty on the demo clock** `[WT #3]`. `/dashboard` opens on "Dnes · pá 11. 9." with five tiles "Bez provozu",
  an all-dash table and "Ten den žádný přístroj neozařoval". The only populated block (load outlook) is below the fold.
  Cause in § 3.
- **No morning landing for the lead** `[WT #4]`. `admin` lands on `/` (84 rows, "Moje 0"). Provoz is one of nine sidebar items.
  PR #56 lands fyzik and lekar on Moje úkoly, and leaves admin on `/`.
- **Tiles that do not match what they open** `[WT #5]`. „Čeká na plánujícího 2“ opens 47 rows (it sets `IncompleteRecords`),
  and „K ověření (QA)“ shows a count but is not clickable. A lead who clicks a number and sees another number stops
  trusting the numbers.

Screenshots from the walkthrough (the same files the PR cites): `ad-dashboard.png` (empty Provoz), `ad-ceka.png` (the 2 vs 47
tile), `ad-qa.png` (QA tile, no link).

This is a redesign of the lead's morning, not a tweak to Provoz. One new screen, **Ranní porada** (`/huddle`), answers
Q1–Q4 above the fold, reuses Provoz's table and bars, and becomes the landing for people who run the department.
Provoz (`/dashboard`) stays as the detail screen behind it.

## 2. Jobs-to-be-done

**LU / operations lead** (the pack names a "souhrnný přehled provozu", not a job title `[LU]`; role is (H)):

1. *When I arrive and the first patients are on the tables, I want to see in one look whether any machine is behind or has a hole
   in its day, so that I can move a patient or call the physicist before the delay spreads.*
2. *When I plan the week, I want to see which new patients start in the next days and whether each has a plan and an
   R&V entry in time, so that no new start (16 min median vs 11 for a daily fraction `[DIL]`) lands on a machine
   without being ready.*
3. *When something is at risk, I want to open exactly that series, and the person who owns the next step, in one click, so that I
   don't ask three people.*
4. *When the numbers look wrong or old, I want the screen to tell me how old the data is, so that I don't act on a stale picture.*

**Department head** (reads, rarely edits; (H)):

1. *When I walk into the huddle, I want one screen I can put on the wall or on a laptop, so that the discussion starts from the same
   numbers for everybody.*
2. *When a series is at risk, I want to see why (no plan, no R&V, no contouring) and who owns it, so that the huddle ends with a
   named person for each item.*
3. *When I compare this week with the last one, I want yesterday's figures next to today's, so that I see a trend, not a snapshot.*
   (Provoz already shows the previous working day. The huddle keeps that comparison on the headline numbers only.)

## 3. The demo-clock vs data-range problem

### Two clocks, one screen

| Source | Range | Who defines "today" |
| --- | --- | --- |
| Series, steps, due dates, KPIs | created 31 Aug – 10 Sep 2026 `[DIL]` | `IAppClock.Today`, fixed by `App:Today` = **2026-09-11** (`appsettings.json`, compose `APP_TODAY` default) `[CODE]` |
| ARIA machine activity | 10 Nov – 4 Dec 2026, 22 working days | the file; "today" does not exist in it |

The two never overlap, so on the demo clock a "today" view of Provoz is empty by construction.

### Root cause

It is not only the clock. Two pieces of code disagree `[CODE]`:

1. The **server** already handles it: `MachineDashboardCalculator.DefaultDate` returns today when the file has data within ±2 days of
   today, otherwise the **latest day in the file** (4 Dec).
2. The **client** ignores that fallback. `defaultDay(latest)` in `web/src/features/dashboard/data.ts` takes `snapWorkday(todayIso())`
   (11 Sep) and only clamps it from above (`t > latest`). Nothing clamps it from below, so the page opens on 11 Sep, 7 weeks
   before the first row.
3. The name `latest` is also wrong. It is the response's `date`, which equals *today* whenever data exists near today. So the page's
   notion of "last day with data" is today in production and 4 Dec only by accident of the fallback. The real first and last day
   of the data is only in `GET /api/dashboard/patient-activity`, which needs `intake.read` (a lead may not have it).
4. The page says "Data z ARIA do pá 4. 12.", but gives no way back and no hint that the shown day is not the day it opened on.

### Options

| Option | Demo | Production | Verdict |
| --- | --- | --- | --- |
| **A. Follow the data's own range, label it** | Opens on 4 Dec with "Data k pá 4. 12. · dnes je pá 11. 9. (demo)" | Opens on today; if the feed is late, opens on the last day with data and says how old it is | **Recommended** |
| B. Configurable demo date for ARIA (`Dashboard:DemoDay=2026-11-17`) | Provoz has data "today" | Unused | Add only if A is not enough on stage. A second clock hides the mismatch. Series and ARIA would then disagree about "today" with no label |
| C. Move `App:Today` into the ARIA range | Provoz has data | n/a | Rejected. All 116 series would be 2+ months overdue and the whole demo path breaks |
| D. Re-date the ARIA file to September | Everything lines up | Falsifies data | Rejected. Not honest, and changes the pack |

### Recommendation: A

- The huddle's **machine day** is: today if the data has rows for today, else the latest working day with rows. It is always shown as
  "Provoz · data k <weekday> <date>". When it is not today, a one-line banner explains it (in-page, not a toast).
- The **series blocks** (starts this week, risks) always use the app's today (`IAppClock.Today`, via `me.today`) and are labelled
  "Dnes <date>" with "(demo)" appended when `App:Today` is set. They do not follow the ARIA range.
- In production the clock sits inside the data range, so the banner only appears when the feed is stale (weekend, ARIA export lag,
  an outage). That is a useful signal on its own (job 4), and it is the same code path as the demo.
- The same rule fixes `/dashboard`: its default day follows the same helper (finding #3).

**Trade-off.** On stage the huddle shows two dates: series "dnes pá 11. 9." and machines "data k pá 4. 12.". We pay that for honesty and
for a single code path that is correct in production. The label turns the mismatch into a fact the presenter can say in one sentence
("provoz je z exportu ARIA, série z naší demo databáze"). If that is still too confusing, option B can be added later as an explicit,
labelled switch without changing the screen.

Needs from the API: the data's first and last day on the machines response (CR-2, additive).

## 4. The huddle screen

Route `/huddle`, title „Ranní porada“. Built from existing pieces: `MachineTable`/`MachineBars` cells, `KpiTile`, the series list.
Every control is a UI SDK component and every saving control has `data-agent-confirm` (this screen has no saving controls; every control navigates).

### 4.1 Above the fold (1440 × 820, and 1366 × 768)

Priority order, top to bottom. The four tiles are the four questions, in the order the lead asks them.

```
┌───────────────────────────────────────────────────────────────────────────────────────────────────────────┐
│ Ranní porada                                      Dnes pá 11. 9. 2026 (demo)  ·  Provoz: data k pá 4. 12. │
│ ┌ banner (only when the machine day ≠ today) ───────────────────────────────────────────────────────────┐ │
│ │ ⓘ Pro dnešek nejsou data z ARIA. Ukazuji poslední den s daty, pátek 4. 12.        [ Zkusit dnešek ]   │ │
│ └───────────────────────────────────────────────────────────────────────────────────────────────────────┘ │
│ ┌──────────────────┐ ┌──────────────────┐ ┌──────────────────┐ ┌──────────────────┐                       │
│ │ Q1 PROVOZ        │ │ Q2 ZPOŽDĚNÍ      │ │ Q3 STARTY TÝDNE  │ │ Q4 V OHROŽENÍ    │   ← tiles, each is a   │
│ │ 262 plánováno    │ │ 36 % > 10 min    │ │ 12 nových        │ │ 5 sérií          │     link to its block  │
│ │ 140 hotovo       │ │ 21 % > 30 min    │ │ 3 s rizikem      │ │ 2 bez plánu      │     below (#anchor)    │
│ │ 5 z 5 přístrojů  │ │ nejhorší: LU3    │ │ první po 14. 9.  │ │ 3 bez R&V        │                       │
│ └──────────────────┘ └──────────────────┘ └──────────────────┘ └──────────────────┘                       │
│ ┌ Přístroje · pá 4. 12. ──────────────────────────────────────┐ ┌ V ohrožení · dnes pá 11. 9. ─────────┐ │
│ │      plán  hotovo  pruh průběhu         zpoždění  mezery    │ │ ▲ Novák J.  start po 14. 9.  OVS dnes │ │
│ │ LU1   57    31     ███████░░░░░░         18 % >10   0       │ │   Chybí plán · Plánuje: nikdo        │ │
│ │ LU2   57    30     ███████░░░░░░         22 % >10   1 (35′) │ │ ▲ Dvořák P. start út 15. 9.  OVS po  │ │
│ │ LU3   59    33     ████████░░░░░ ⚠       41 % >10   0       │ │   Plán hotov, R&V nezadáno · Fyzik A │ │
│ │ LU4   55    36     █████████░░░░  do 12:30           –      │ │ ● Svoboda K. start čt 17. 9.  OVS st │ │
│ │ LU5   34    10     ███░░░░░░░░░░         12 % >10   2 (20′) │ │   Chybí kontura · Lékař B            │ │
│ │ Celkem 262  140    +4 plán proti čt 3. 12.   [ Provoz ▸ ]│ │                     [ Všech 5 ▸ ]    │ │
│ └─────────────────────────────────────────────────────────────┘ └──────────────────────────────────────┘ │
└───────────────────────────────────────────────────────────────────────────────────────────────────────────┘
below the fold:  Starty tento týden (by day)  ·  Výhled vytížení (the existing ForecastCard)
```

Numbers above are layout placeholders, not measurements.

**Rules for the layout**

- **Tiles answer, they do not decorate.** Each tile has one headline number and at most two supporting lines. The tile is a link
  that moves focus to its block on the same page (Q1/Q2 → the machine block, Q3 → starts, Q4 → risk list). Tiles never navigate to
  another page, so the count and the opened list are the same query (§ 4.4).
- **Machine block and risk block sit side by side** from 1280 px; below that they stack in the order Q1, Q2, Q4, Q3.
- **Order inside the risk list** is by urgency, not alphabetical (§ 4.3).
- **Colour.** Warnings use `warn`/`warn-bg`; the brand orange is never a warning. Severity is never colour only: it has an icon
  (▲ critical, ● warning) and text, so it works in print and for colour-blind users.
- **Wall mode (nice to have).** No new mode. The screen is readable at 1366 × 768 and at 125 % zoom.

### 4.2 Per-machine row

One row per machine, same machines as Provoz (`range.machines`), for the **machine day** (§ 3).

| Column | Meaning | Source |
| --- | --- | --- |
| Přístroj | Machine name; model as a small caption, as in Provoz | `lookups.machines` |
| Plán | Patients booked that day: `TreatedPatients` (distinct patients, cancelled excluded) | `MachineDayCellDto` |
| Hotovo | `CompletedPatients`; "zbývá" = `RemainingPatients` is the unfilled part of the bar | `MachineDayCellDto` |
| Pruh | One bar, done / remaining, same colours and legend as „Průběh ozařování“ | `MachineBars` |
| Zpoždění | Share of treatments started > 10 min after the booked time, and the median in minutes; the > 30 min share on hover/expand | CR-1 |
| Mezery | Number of idle gaps > 15 min (H, threshold) between two treatments inside the operating window, and the longest, e.g. `1 (35′)` | CR-1 |
| Provoz | `FirstStart – LastEnd`. A window shorter than the median of the other machines by more than 3 h shows as a neutral note "do 12:30" (LU4 pattern), not a warning | `MachineDayCellDto` |

Row states:

- **No rows for the machine that day** → "Bez provozu" (grey), not "0". It never gets a warning, because a machine with no booking is
  a fact the lead may already know (maintenance, QA day).
- **Delay worse than the department** (more than 10 points above the all-machine share) → ⚠ next to the number, and Q2 names that machine.
- **Delay figures absent** (older server, or too few measured starts, fewer than 5) → "–" with the hint "méně než 5 měřených zahájení".
  Never show a percentage of 1 or 2 rows.
- The row opens `/dashboard?den=<machine day>` (the detail Provoz) with the machine's column highlighted. No other navigation.

**Delay definition** (also in the info hint): `ActivityStart − AppointmentDateTime` for treatment activities with an actual start;
rows with |delay| ≥ 3 h are left out as rescheduling or noise (528 of 2,760 events `[DIL §5 Q9]`, to confirm with MOÚ).
The denominator is shown ("z 49 měřených").

### 4.3 Starts this week, with risk flags

**Window.** Starts from the huddle's *series today* up to and including the 5th working day after it (so Friday shows Mon–Fri next
week, Monday shows the working week). Grouped by start day; each day heading shows its **OVS date**, because a Monday start is
a Friday task (`RecordAndVerifyDate`, derived, never edited `[CONTRACTS §1]`).

```
┌ Starty tento týden · 12 sérií ───────────────────────────────────────────────────────── [ vše v přehledu ▸ ]┐
│ po 14. 9.  (OVS pá 11. 9., dnes)   4 starty                                                                 │
│   ▲ Novák J.      1/1  3DCRT   LU2   S✓ K✓ P✗ O– V✗   Plánuje: nikdo          chybí plán + R&V nezadáno      │
│   ▲ Dvořák P.     1/1  IMRT    LU3   S✓ K✓ P✓ O✗ V✗   Plánuje: Fyzik A       QA a R&V otevřeno, OVS dnes    │
│   ○ Král M.       2/1  3DCRT   LU1   S✓ K✓ P✓ O– V✓   Plánuje: Fyzik B       v pořádku                      │
│ út 15. 9.  (OVS po 14. 9.)         3 starty                                                                 │
│   ● Svoboda K.    1/1  SBRT    LU5   S✓ K✗ P✗ O✗ V✗   Plánuje: nikdo          chybí kontura (termín včera)   │
│ …                                                                                                           │
└─────────────────────────────────────────────────────────────────────────────────────────────────────────────┘
```

Each row is one link to `/series/$id` (the detail), the person next to the flag is the owner of the next open step.

**Risk rule** (computed in the browser from the series list; no server change, § 8). For an active, not archived series with
`StartDate` in the window:

| Flag | Condition | Reason text |
| --- | --- | --- |
| ▲ Critical | an open step is blocking and its deadline is **today or passed**: `Planning` open and the R&V date ≤ today, or `RecordAndVerify` open and the R&V date ≤ today | „Chybí plán, OVS je dnes“ / „R&V nezadáno, OVS je dnes“ |
| ▲ Critical | `StartDate` ≤ the next working day and `Planning` or `RecordAndVerify` open | „Start zítra, plán není hotový“ |
| ● Warning | `Planning` open with no assignee (`Highlights.MissingPlanner`), or `Contouring` open past its `ContouringDate`, with a start in the window | „Plán nemá řešitele“ / „Nezakresleno včas“ |
| ● Warning | an open course step is late (`Highlights.HasOverdueStep`) | „Krok po termínu: <název>“ |
| ○ OK | none of the above | „V pořádku“ |

A series with several reasons shows the worst flag and all reasons. Within a day, order: critical, warning, OK; then by lateness.
Q4 counts critical + warning rows in the window, so the count equals the number of flagged rows in the list below it.

QA (`Verification`) counts as blocking only for courses whose technique requires it. A step that is not required is not shown as open
(walkthrough finding #6 is separate and not fixed here).

### 4.4 Tiles whose counts always equal what they open

Rule: **a tile's number is `length` of the list it links to**, produced by the same function from the same response, in the same render.
No tile has its own query. Concretely:

| Tile | Number | Opens | Why it is equal |
| --- | --- | --- | --- |
| Q1 Provoz | sum of `TreatedPatients` over machines for the machine day | the machine block (the sum of its rows) | rows are the cells the sum is made of |
| Q2 Zpoždění | share of late starts over all measured starts of the day | the machine block, delay column | same cells |
| Q3 Starty týdne | rows in "Starty tento týden" | that list | the number is `rows.length` |
| Q4 V ohrožení | flagged rows in the same list | the risk list, a filtered view of Q3's rows | derived from Q3's rows |

For the series overview tiles (`/`, finding #5), the rule is the same, and today it is broken in two places. Fixing them is a separate
change request (CR-3, optional): two new `SeriesFilter` values, `WaitingForPlanner` and `AwaitingVerification`, so „Čeká na plánujícího“
opens exactly its count and „K ověření (QA)“ becomes a link. Until then the huddle does not reuse those two tiles.

### 4.5 States

Each block loads and fails on its own; one failing call never blanks the screen.

| State | What the lead sees |
| --- | --- |
| **Loading** | Four tile skeletons and two block skeletons at their final sizes (no layout jump). A block that has its data renders at once. Old numbers stay, dimmed, while a changed day reloads |
| **No data for the day** | Banner (above) with the last day that has data and a button „Zkusit dnešek“ when today is not the shown day. Machine tiles Q1/Q2 show "–" and "Bez dat", never 0. Series blocks are unaffected |
| **No data at all** (the file is empty or was never imported) | Machine block replaced by one empty state: "Z ARIA zatím nepřišla žádná data." with a link to Import (shown only with `intake.read`) |
| **Partial: some machines missing** | Rows without cells show "Bez provozu". The tile says "4 z 5 přístrojů" |
| **Partial: day in progress** | The data day is today and the last measured start is earlier than now: caption "naposledy zaznamenáno v 10:42" next to the machine title (feed lag is visible) |
| **Partial: delay figures missing** | "–" per row (§ 4.2), Q2 reads "Zpoždění zatím nelze určit" |
| **Partial: no `series.read`** | Q3/Q4 and the right-hand block are not rendered (not greyed out); Q1/Q2 span the width |
| **Partial: no `dashboard.read`** | The screen is not offered (route guard as `/dashboard`); landing falls through (§ 5) |
| **Nothing starts this week** | "Tento týden nezačíná žádná série." Q3 = 0, Q4 = 0, both neutral (not green celebration) |
| **Error** | Block-level notice with a retry button (`ErrorNotice`), the other blocks stay |

## 5. Landing

Decided by permission, never by role name. Build on PR #56 (`landingPath` in `web/src/app/auth.tsx`, today: `step.complete` and not
`users.manage` → `/my/tasks`, otherwise `/`). The order becomes, first match wins:

| # | Rule | Lands on | Who it is today |
| --- | --- | --- | --- |
| 0 | A `?redirect=` from a link | the link | everybody (unchanged from #56) |
| 1 | `step.complete` and not `users.manage` | `/my/tasks` | fyzik, lekar (unchanged from #56) |
| 2 | `dashboard.read` | `/huddle` | admin (changes from `/`), and a future lead role |
| 3 | `series.read` | `/` | anybody with a list but no dashboard |
| 4 | else | the first page the user may open | – |

- Rule 2 is the only change to #56's logic. Admin needs `users.manage` to be excluded from rule 1, and that exclusion is the existing #56 behaviour.
- Fyzik and lekar can still open the huddle from the sidebar item „Ranní porada“ (all three roles have `dashboard.read`
  `[CONTRACTS §3]`); it sits first among the operations items, above Provoz.
- A dedicated lead role (`OperationsLead`: `series.read`, `dashboard.read`, notifications, no step permissions) is not needed for the landing.
  The rule already covers it. Seeding it is an option (CR-4, optional, lane A) and is useful for the demo story of three different people.
- `/dashboard` and `/` stay reachable from the sidebar and by link. The huddle header has one link back to each ("Provoz podrobně", "Přehled sérií").
- The permission guard on `/huddle` is `dashboard.read` (`RequirePermission`); the series blocks check `series.read` themselves.

## 6. Acceptance criteria

Run on the standard e2e stack (`App:Today` = 2026-09-11, ARIA pack 10 Nov–4 Dec) unless stated.

1. **Given** `admin` logs in, **when** the login completes, **then** the browser is on `/huddle` and the heading is „Ranní porada“.
2. **Given** `fyzik` or `lekar` logs in, **when** the login completes, **then** they are on `/my/tasks` (unchanged), and **when** they open „Ranní porada“ in the sidebar, **then** the huddle renders without a permission error.
3. **Given** a user with `dashboard.read` and without `step.complete`, **when** they log in, **then** they land on `/huddle`. **Given** a user with neither `dashboard.read` nor `step.complete`, **when** they log in, **then** they land on `/`.
4. **Given** the demo clock is outside the ARIA range, **when** the huddle opens, **then** the machine block shows the last day with data (pá 4. 12.), the banner names that day, and Q1 is not 0 and not "–".
5. **Given** the banner is shown, **when** the lead presses „Zkusit dnešek“, **then** the machine block shows today with "Bez dat" and Q1/Q2 show "–" (never 0), and the series blocks do not change.
6. **Given** the clock is inside the data range (e.g. `App__Today=2026-11-17`), **when** the huddle opens, **then** there is no banner and the machine block shows today.
7. **Given** any state, **when** the page header renders, **then** it shows both dates: „Dnes <date>“ for the series (with „(demo)“ when `App:Today` is set) and „Provoz: data k <date>“.
8. **Given** the machine day has rows, **when** the huddle renders, **then** each machine row shows planned, done, a done/remaining bar, a delay figure and a gap figure, and the sum of the plan column equals Q1's number.
9. **Given** a machine has fewer than 5 measured starts, **when** its row renders, **then** the delay cell shows "–" and no percentage.
10. **Given** a machine has no rows for the day, **when** its row renders, **then** it reads „Bez provozu“ with no warning mark, and the Q1 supporting line counts it out ("4 z 5 přístrojů").
11. **Given** a series starts in the window, **when** the list renders, **then** it appears under its start day, the day heading shows that day's OVS date, and a Monday heading shows a Friday OVS date.
12. **Given** a series has `Planning` open and its OVS date is today, **when** the list renders, **then** it carries the ▲ critical flag and the reason „Chybí plán, OVS je dnes“, and it is listed above warning and OK rows of the same day.
13. **Given** the window contains N series with a ▲ or ● flag, **when** the huddle renders, **then** Q4 shows N and the risk list has exactly N rows. **Given** the window contains M series, **then** Q3 shows M and „Starty tento týden“ has exactly M rows.
14. **Given** a flagged row, **when** the lead clicks it, **then** `/series/$id` for that series opens (one click, one screen change).
15. **Given** the user presses a tile, **when** the click completes, **then** focus is on the heading of the tile's block and the URL does not change page.
16. **Given** the series request fails, **when** the huddle renders, **then** the machine block and Q1/Q2 are still shown, and the series blocks show an error with a retry button.
17. **Given** a user without `series.read`, **when** the huddle renders, **then** Q3, Q4 and the risk block are absent and Q1/Q2 use the full width.
18. **Given** the page is loading, **when** the first block has data, **then** it renders without waiting for the others, and no block changes height when the next one arrives.
19. **Given** a viewport of 1366 × 768 and of 1440 × 820, **when** the huddle has loaded, **then** the four tiles, the machine block's five rows and the first three risk rows are visible without scrolling.
20. **Given** a screen reader, **when** the huddle loads, **then** every tile, row and link has an accessible name that includes the number and what it counts, and severity is announced as text ("kritické", "varování").
21. **Given** nothing starts in the window, **when** the huddle renders, **then** Q3 and Q4 show 0 with "Tento týden nezačíná žádná série." and neither is styled as a warning.

## 7. UX task budgets (`tests/e2e/ux/`, PR #51 harness)

Budgets use `budget(cost, { maxClicks, maxScreens, maxKlmSeconds })`. Targets are design targets. As in PR #51 they are re-set to
*measured + 20 %* (rounded up) when the first implementation is measured, but they may not be loosened beyond the targets without
a design review. Login is part of every measured task (3 clicks, 13 keys, about 9.8 s KLM after #56).

| Task | Setup | Steps counted | Target clicks | Target screens | Target KLM | Also asserts |
| --- | --- | --- | --- | --- | --- | --- |
| **`lead-answers-four-huddle-questions`** (admin) | fresh DB | login → read the four tiles | ≤ 3 (the login only) | 1 | ≤ 10.5 s | after login the URL is `/huddle`; the four tiles are visible without scrolling at 1440 × 820 and 1366 × 768; Q1 ≥ 1, Q2 has a percentage, Q3 and Q4 are integers; each tile's number equals the row count of its block (AC 8, 13) |
| `lead-opens-risky-series` | as above | login → click the first ▲ row | ≤ 4 | 2 | ≤ 13 s | the detail shows the series whose name was in the row |
| `lead-recovers-from-stale-data` | demo clock | login → banner is shown → „Zkusit dnešek“ | ≤ 4 | 1 | ≤ 12 s | Q1 shows "–", not 0; series blocks unchanged (AC 4, 5) |

Wall time is recorded, not budgeted (as in #51). A soft check: the four tiles show their numbers within 2 s of the landing on the
local stack (a regression alarm, not a gate).

Pass condition for the epic: `lead-answers-four-huddle-questions` passes twice in a row on a fresh DB, and the existing `morning-check`
budget of fyzik is unchanged.

## 8. API impact

### What already exists (`GET /api/dashboard/machines`, `/api/series`) `[CODE]`

- `GET /api/dashboard/machines?date=` → `MachineDashboardDto { date, days[5], machines[], metrics[], cells[] }`; a cell = `machine, day,
  treatedPatients, operatingHours, interrupted, stereotactic, paediatric, newSetups, completedPatients, remainingPatients, firstStart,
  lastEnd`. This covers **Q1 fully** (plan, done, remaining, operating window).
- `GET /api/dashboard/machines/forecast` and `/suggestion` (the load outlook, already used by `ForecastCard`).
- `GET /api/series?filter=&sort=StartDate&pageSize=` → items with `startDate`, `recordAndVerifyDate`, `daysToStart`, `steps[]`
  (status, `isLate`, `dueDate`, assignee per step), `courses[]`, `highlights` (`missingContouringDate`, `missingPlanner`,
  `hasOverdueStep`), planner and physician names; `kpis` (`contouringOverdue`, `waitingForPlanner`, `startingWithin3Days`,
  `awaitingVerification`). This covers **Q3 and Q4**, computed in the browser. No new endpoint, no new filter. The window is
  fetched with `sort=StartDate`, a page size covering all active series, and cut on `daysToStart`.
- `me.today` (the app's clinical today) is already exposed.

### What is missing: three small, additive change requests

Per `AGENTS.md`, contracts are frozen. These are **requests**, not changes. All are additive (new optional fields, nothing renamed or
removed), so the generated client and existing screens keep working.

**CR-1: delay and gap figures per machine and day.** *Needed for Q2 (delays), the only question with no data in the API today.*

- *What:* new fields on `MachineDayCellDto`: `startsMeasured` (int), `startedLate10` (int), `startedLate30` (int),
  `medianDelayMinutes` (int?), `idleGaps` (int, gaps > 15 min inside the operating window), `longestGapMinutes` (int?).
- *Why:* the lead's second question. The importer already holds `Appointment` and `Start` for every row, so the data is there; only the
  calculation (`MachineDashboardCalculator.Compute`) and the DTO are missing. Computing it in the browser is not possible (rows are not exposed).
- *Rules to freeze with it:* delay = `Start − Appointment` for treatment activities with a start, |delay| < 3 h; gap = time between
  the end of one treatment and the start of the next on the same machine, same day.
- *Contract text:* `docs/CONTRACTS.md` § "Integrations, dashboard": `MachineDayCellDto` gains the six fields; the `Dashboard.docx` indicator list
  is unchanged. Owner: lane D.
- *No patient data:* aggregates only; nothing is logged.

**CR-2: the data's own range on the machines response.** *Needed for the honest default day and the "data k" label.*

- *What:* `MachineDashboardDto` gains `dataFrom` and `dataTo` (`DateOnly?`, null when there is no data).
- *Why:* today the page infers "last day with data" from `date`, which equals *today* when data exists near today (§ 3, point 3).
  The only other source needs `intake.read`.
- *Contract text:* one line under `GET /api/dashboard/machines`. Owner: lane D.

**CR-3 (optional, not needed by the huddle): filters that match their tiles.** *Finding #5.*

- *What:* `SeriesFilter` gains `WaitingForPlanner` and `AwaitingVerification` (meanings = the two KPI definitions).
- *Why:* „Čeká na plánujícího“ (2) opens 47 rows; „K ověření (QA)“ is not a link.
- *Contract text:* two rows in § "Series filters"; the two KPI tiles then become links. Owner: lane B.

**CR-4 (optional): seed role `OperationsLead`** (`series.read`, `dashboard.read`, notifications; no step permissions). Lane A. Not
needed for the landing rule. Useful for demonstrating the lead as a third persona.

If CR-1 is not accepted, the huddle still ships with Q1, Q3 and Q4, and Q2 reads "Zpoždění zatím nelze určit" (the "delay figures missing"
state in § 4.5). If CR-2 is not accepted, the page can show "data k <date>" only for the fallback case, and the label is wrong in the
rest. That is why CR-2 goes first.

## 9. Out of scope, and implementation plan

### Out of scope

- A live "now" line, real-time delays of the day in progress, or auto-refresh. The huddle shows the data it has. A manual reload is enough for the demo.
- Rescheduling a patient or moving a start date from the huddle. The huddle only reads and links to the detail.
- Notifications to the lead ("LU3 is 41 % late").
- Forecasting delays, and any use of the AI assistant on this screen. (If the assistant sees the huddle, it does so through the same controls as any screen.)
- Per-physician or per-technique statistics (`/statistics`).
- Fixing finding #6 (QA shown as pending when not required), #1, #2, #7, #8.
- A configurable demo date for ARIA (option B, § 3). Added only if option A proves too confusing on stage.
- A "wall display" mode, print layout, or e-mail digest.
- Changing the ARIA data or the series seed.
- The lead role (CR-4) and the tile filters (CR-3), which are small follow-ups.

### Implementation plan: three stacked PRs

Each PR has one concern and can be reviewed alone. PR 2 is based on PR 1, PR 3 on PR 2. If PR 3 slips, PRs 1 and 2 are still valuable.

| PR | Title | Concern | Lane | Contents |
| --- | --- | --- | --- | --- |
| **1** | `fix(dashboard): Open Provoz on a day with data and say how old it is` | The honest default day (§ 3). Fixes finding #3 for `/dashboard` as it stands | D (API), C (web) | CR-2 (`dataFrom`/`dataTo`, contract line, one backend test); one helper `defaultDay` that follows the data; banner „Pro dnešek nejsou data… [Zkusit dnešek]“; `latest` renamed to what it is |
| **2** | `feat(dashboard): Delay and gap figures per machine and day` | The missing Q2 data | D | CR-1 (six fields, calculator, tests with a hand-computed day, contract text); in Provoz the table gets a „Zpoždění“ and „Mezery“ indicator tab as the first consumer, so the API is exercised on screen |
| **3** | `feat(web): Ranní porada screen and landing for the department` | The screen and its landing | C | `/huddle` (tiles, machine block, starts-this-week with risk flags, states); sidebar item; `landingPath` rule 2 (on top of #56); UX tasks of § 7; acceptance criteria 1–21 |

Dependencies: PR 3 needs #56 (merged or in its base) and PRs 1–2. PR 1 touches the Provoz page and PR 3 reuses its parts; PR 3
extracts `MachineTable` cells for reuse and does not change Provoz's behaviour.

**Definition of done for the epic:** `dotnet build`, `dotnet test`, `npm run build`, `npm run lint` pass; the three UX tasks pass twice
on a fresh DB; the final report has screenshots of the huddle at 1440 × 820 and 1366 × 768 with real data, in each state of § 4.5 that can be
reproduced, and a recording of admin login → huddle → risky series.

## 10. Open questions and not verified

Questions for MOÚ staff (extend `day-in-life.md` § 5):

1. Is the lead the person who reads this screen in the morning huddle, or is it the head physician? (decides the landing role)
2. Is "at risk" right as defined (plan or R&V not done by the OVS date, no planner, contouring late)? Which of these do they act on?
3. Is a 10 min / 30 min delay and a 15 min gap the right threshold for "late" and "hole in the day"?
4. Is "this week" the next 5 working days, or the calendar week?
5. Is LU4 closed in the afternoon on purpose? If so, should the huddle say "do 12:30" as a fact or as a warning?

Not verified in this document:

- No code was run. The screenshots and findings come from the walkthrough (`ux-walkthrough`), not from a new run. The root cause in § 3 is
  from reading `data.ts` (`defaultDay`, `useMachineRange`), `MachineDashboardService.cs` (`DefaultDate`) and `appsettings.json`.
- The numbers in the wireframes are layout placeholders. The counts of series that start in the window on the demo clock, and the
  delay shares per machine, were not computed here. The 36 % / 21 % / 37 of 105 figures are from `day-in-life.md`.
- Whether the series list endpoint returns all active series in one page for the window query (page size limit) must be checked in PR 3.
- #56 is assumed to be merged before PR 3. If it changes `landingPath`, rule 2 must be rebased on it.
