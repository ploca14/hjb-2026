# Progress log

## Phase 0 – skeleton and contracts – done
## Phase 1 – four lanes – done (all merged into `main`)
## Phase 2 – integration – done
## Phase 3 – verification and hand-over – done

| Lane | Status |
| --- | --- |
| A – Data | merged: 116 series / 96 courses migrated, 5 data issues |
| B – API | merged: all auth + feature endpoints |
| C – Frontend | merged: all screens on real data, MSW removed |
| D – Integrations | merged: intake, ARIA outbox + fake ARIA, e-mail, LU dashboard |

**Last verified:** `dotnet build` ✅ · `dotnet test` ✅ 78 passed, 1 skipped (dev-only simulator) · `npm run build` ✅ ·
`npm run lint` ✅ · `docker compose up --build` from an empty database ✅ · Playwright demo path (`tests/e2e/run-fresh.sh`)
✅ twice in a row · browser console: no JS errors (only the expected 401 from `/api/auth/me` before login).

## Demo path as tested (`tests/e2e/demo-path.spec.ts`)

1. `fyzik` logs in → Přehled with migrated series, overdue KPI.
2. `curl` CT simulation (replay is idempotent) → Import → confirm → series C1, Stažení dat open.
3. Assign Stažení dat to yourself, Hotovo with hand-over to `lekar` → Konturace open; ARIA batch file (physicist),
   ARIA API `UpdateDoctorAssignedToPatientRequest` (physician) in the fake ARIA console, hand-over e-mail in Mailpit.
4. **Fail mode (moved before step 5's original place):** fail mode on, re-assign Konturace to another physician →
   outbox shows `Failed` → fail mode off → `Sent`. Fail mode affects only the ARIA REST channel, which carries the
   physician (Contouring) assignment, so it must happen while Konturace is still open.
5. `lekar` completes Konturace and assigns the planner.
6. Klasická tabulka and Kanban show the series (Kanban column Plánování).
7. `admin`: migration report, data issues, give Lékař one permission (the test reverts it).

Live demo commands: see `docs/DEPLOYMENT.md`; intake curl:
`curl -X POST localhost:8080/api/v1/ct-simulations -H 'X-Api-Key: demo-ct-key' -H 'Content-Type: application/json' -d '{"patientId":"8611156316","lastName":"Bondarenko","firstName":"Jitka","courseId":"C2.1","ctSimDate":"2026-09-17"}'`
