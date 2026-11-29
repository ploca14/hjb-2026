# A day in the life: RT-CareFlow roles

We cannot interview MOÚ staff before the demo, so this document stands in for them. Every claim carries a source tag.
Tags: `[V]` = `HACKATHON_2026_MOU_Výzva KRO.docx`, `[P]` = `07-rt-careflow-nikl-prezentace.pdf`, `[Obr]` = `Obrazovky.pdf`,
`[Popis]` = `Popis funkci.txt`, `[DB]` = `Zadani_popis_databaze.docx`, `[LU]` = `6. pacienti LU/` (`zadání.txt`, `Dashboard.docx`,
`ActivityNameENU*`), `[CSV]` = `PatientActivity.csv`, `[Series]` = `Naplneni sérií.txt` (migrated legacy series),
`[CT]` = `5. pacienti z externich systemu/`, `[CONTRACTS]` = `docs/CONTRACTS.md`. `computed` means
[`scripts/analyze.py`](scripts/analyze.py) produced the number (aggregates only; no names, birth numbers or IDs).
`(H)` marks a guess that has no source; each one is listed again in section 5 as a question for MOÚ staff.

**Data caveats.** The activity file covers 22 working days (10 Nov – 4 Dec 2026) and 4,155 events; 1,395 future
appointments have no actual start `[CSV: computed]`. The migrated series cover 116 series created 31 Aug – 10 Sep 2026
`[Series: computed]`. The step timestamps in `[Series]` are migration placeholders (`SYSDATETIME()`), so only the created,
start and Zakreslení dates are usable for lead times.

## 1. Roles

| Role | Goal | Owns | What makes the day bad |
| --- | --- | --- | --- |
| **Radiologický fyzik** (`MedicalPhysicist`) | Every series has its data downloaded, is planned, verified and entered in R&V (OVS) before the start date | Stažení dat, Plánování, Ověření (QA), Zadání do R&V, Zahájení `[CONTRACTS §2]`; archiving and the CT intake queue `[CONTRACTS §3]` | A series with Zakreslení but no Plánuje (highlighted today) `[Popis]`; a start date that is days away with no plan `[Obr: "Méně než 3 dny", "K plánování"]`; retyping data that ARIA already has `[V]` |
| **Lékař** (`Physician`) | Contouring is done before planning has to start, so treatment is not delayed | Konturace; confirms the plan side `[CONTRACTS §2]` | A missing Zakreslení is highlighted today, "Nezakresleno včas" `[Popis][Obr]`; having to ask a physicist where a series stands `[V: "předávání úkolů"]` |
| **LU / operations lead** | The five machines run full days, and a new start or plan change does not break a day | Reads the LU1–LU5 overview; no write steps in the pack `[LU: zadání.txt]` | A machine with a gap or an overrun; a new start (`1_New Start`, 16 min median vs. 11 min for a daily fraction) landing late `[CSV: computed]`. Role is (H): the pack only names a "souhrnný přehled provozu", no job title |
| **Admin** | Users, permissions, lookups and the migrated data stay correct | Users, roles, lookups (LU machines, techniques, sites), data issues, outbox `[CONTRACTS §3]` | Wrong or missing permissions `[V: "řízení přístupu"]`; a failed ARIA or e-mail message nobody notices (H) |

All four sit on top of the goal `[V]`: "úspora času při předávání informací", "rychlejší identifikace úkolů po termínu",
"dřívější zahájení léčby".

## 2. A typical day per role

Anchor times come from the machines: first activity about 6:45–7:00 and last about 18:00–19:23 `[CSV: computed][LU: Dashboard.docx]`,
with 436 appointments at 7:00 and a dip to 128 at 13:00 (lunch) `[CSV: computed]`. Everything else is (H).

### Radiologický fyzik
| Time | What happens | Source |
| --- | --- | --- |
| 07:30 | Opens the main list, applies "K plánování" / "Méně než 3 dny"; scans the pink Zakreslení cells and orange Plánuje cells | `[Obr][Popis]` |
| 08:00 | Confirms yesterday's CT intake records (new series arrive from the CT system as CSV or API; nothing is created without the operator) | `[DB][CT]` |
| 08:30–12:00 | Downloads data, plans (3 days for 3DCRT, 5 for IMRT/RA/SBRT) in the planning system; marks steps done | `[Obr: Technika]` (Planning in Eclipse is (H)) |
| 11:00 (H) | Interrupted by a physician: "is my patient planned?" | (H) |
| 13:00–15:00 | QA (Ověření) for courses whose technique requires it; enters the plan in R&V (OVS) for tomorrow's starts | `[Obr: Technika "Ověření"][Popis: OVS = previous working day]` |
| 15:00 | Checks starts for the next working day; a Monday start means OVS on Friday | `[Popis]`; 37 of 105 starts are Mondays, 2 are Fridays `[Series: computed]` |
| 15:30 | Hand-over: leaves notes for a colleague (the Poznámka column holds things like "nové CT", "LU3, nové CT") | `[Obr: Poznámka]` |

### Lékař
| Time | What happens | Source |
| --- | --- | --- |
| 07:00–08:30 (H) | Clinic or treatment visits; no time for the app | (H) |
| 09:00 | Opens the list filtered to their patients; looks for series without Zakreslení | `[Obr][Popis]` |
| 09:30–12:00 | Contours the series (a median of 2 working days between creating the series and Zakreslení; up to 6) | `[Series: computed]` |
| 12:00 | Marks Konturace done and, ideally, names the planning physicist; that physicist gets an e-mail | `[CONTRACTS §2: nextAssigneeUserId][V: e-mail notifications]` |
| 14:00 | Reacts to the physicist's question or a changed start date (note "posunuta na 23.9 na přání") | `[Obr: Poznámka]` |

### LU / operations lead
| Time | What happens | Source |
| --- | --- | --- |
| 06:45 | First treatments start on every machine (median first activity 6:44–6:54) | `[CSV: computed]` |
| 07:00–18:00 | Glances at LU1–LU5: patients per machine per day (49–60 in the mock-up), hours open (7:00–18:53, sometimes 19:23) | `[LU: Dashboard.docx][CSV: computed]` |
| Throughout | Absorbs delays: 36% of daily treatments start more than 10 min after the slot and 21% more than 30 min | `[CSV: computed, \|delay\| < 3 h]` |
| Daily | Watches counts of new starts, children, stereotactic and "On Break" patients | `[LU: ActivityNameENU - popis.docx]` |
| (H) | Talks to physicists when the plan for a new start is not ready | (H) |

### Admin
| Time | What happens | Source |
| --- | --- | --- |
| Rarely | Adds a user, changes a role, adds a technique or machine | `[CONTRACTS §3][Obr: Číselníky]` |
| Daily (H) | Checks the outbox and data issues for failures | `[CONTRACTS §3: outbox.read, dataissues.manage]` |

## 3. Task inventory

Frequency and criticality are estimates unless a source is given. "Route" is the screen in `web/src/routes/_app/`.

| Task | Role | How often | If late or wrong | Route | Source |
| --- | --- | --- | --- | --- | --- |
| See series that need attention (highlighted Zakreslení / Plánuje, "Méně než 3 dny", "K plánování") | Physicist, physician | Several times a day (H) | Treatment start slips; the only built-in warnings of the old app | `/` and `/classic` | `[Popis][Obr]` |
| Mark Konturace done | Physician | About 13 new series per working day (116 created over 9 working days); median 2 working days to Zakreslení | Planning cannot start | `/series/$id`, `/kanban` | `[Series: computed][CONTRACTS §2]` |
| Plan, then assign the planning physicist | Physicist | Same rate | Start date missed; 40 of 85 open legacy series have no Zakreslení and 2 have Zakreslení but no planner | `/series/$id`, `/my/tasks` | `[Series: computed][Popis]` |
| Enter in R&V (OVS) the working day before the start | Physicist | Daily for the next day's starts | A new start cannot be treated | `/series/$id` | `[Popis][CONTRACTS §2]` |
| Verify (QA) for techniques that need it | Physicist | Per course | Unverified plan reaches the machine | `/series/$id` | `[Obr: Technika][CONTRACTS §2]` |
| Confirm CT intake | Physicist | Per CT batch; 4 batches in the sample | Duplicate or missing series | `/import` | `[CT][DB]` |
| Create a series by hand | Physician, physicist | Rare, when no CT feed exists | Same as above | `/series/new` | `[DB: "ručního vytváření"]` |
| Check machine load and delays | LU lead | Throughout the day | Idle machines or long waits | `/dashboard` | `[LU][CSV: computed]` |
| Open my own tasks and patients | Physicist, physician | Daily (H) | Items forgotten after a hand-over | `/my/tasks`, `/my/patients` | (H) |
| Statistics: plans per physicist, physician and technique per month | Physicist, lead | Monthly (H) | None in the short term | `/statistics` | `[Popis: "Statistika přístrojů, lokalit, fyziků a lékařů"][Obr: Statistika]` |
| Archive a finished series | Physicist | Per series | The main list fills up | `/` | `[Popis][CONTRACTS §3: archive.manage]` |
| Manage users, roles, lookups, data issues, outbox | Admin | Rare | Wrong access or lost messages | `/admin/*` | `[CONTRACTS §3]` |

## 4. Top 5 tasks (frequency × criticality)

1. **Spot what needs attention today.** Success: the physicist sees all their overdue and due-within-3-days steps, and
   the physician sees every series without Zakreslení, on one screen with no clicks or filters. Source: `[Popis][Obr]`.
2. **Hand a series from physician to physicist.** Success: marking Konturace done and naming the planner takes one action,
   and the planner is notified (e-mail and in-app) without anyone phoning. Source: `[V][CONTRACTS §2]`.
3. **Plan and enter in R&V before the start.** Success: the OVS date is shown on every series, a Friday date is shown for
   Monday starts, and a start with no plan is visibly late. Source: `[Popis][Series: computed]`.
4. **Confirm CT intake.** Success: a new CT appears in the queue within the polling interval and one confirmation creates
   the series with the due dates already computed; duplicates are flagged, never created. Source: `[DB][CT]`.
5. **Read the machine day (LU1–LU5).** Success: the lead sees patients and hours per machine, delays and
   new starts for today at a glance, with no spreadsheet. Source: `[LU][CSV: computed]`.

## 5. Hypotheses (questions for MOÚ staff)

1. Is there a distinct "LU lead" role, or does the head physicist or a nurse read the LU overview? Who is it?
2. Who makes the daily morning pass over the main list, and what time? Does it happen on paper or in the app?
3. Is the order Stažení → Konturace → Plánování → Ověření → OVS → Zahájení always the same, and who actually does Stažení?
4. How often is a start date moved, and by whom ("posunuta na 23.9 na přání")? Should that notify the physicist?
5. How many plans does one physicist make per day, and when do physicians get interrupted by status questions?
6. Do physicians use the app themselves or ask the physicist to update it? (This decides whether the physician view needs to be quick.)
7. Is Zakreslení the same as Konturace done? Why does an archived series sometimes have no Zakreslení?
8. Are LU1–LU5 always the same hours? The sample shows LU4 mornings only (almost no afternoon treatments), while
   `Dashboard.docx` shows LU4 open until 17:47. Is LU4 reserved for something?
9. What does a 3 h gap between appointment time and actual start mean (528 of 2,760 events)? Rescheduling, or data noise?
10. Who reads the e-mail notifications, and at what frequency do they stop being useful?
11. How many users are logged in at the same time, and from which workstations (the old app needs Access installed)? `[Spusteni aplikace.txt]`
12. Should the physician see the physicist's planning steps read-only, or may they touch them? (Today `step.override` is admin only.)
