# Progress log

## Current status (30 Nov 2026, hand-over to MOÚ IT)

The hackathon phases below are done; since then the app was hardened for a hospital server. Install guide for IT:
[NASAZENI.md](NASAZENI.md) (Czech quick start, detail pages in `nasazeni/`); all settings: [DEPLOYMENT.md](DEPLOYMENT.md).

**Done for production**

- Production compose (`compose.yml`, image from GHCR): empty database, only the `admin` account, three required settings (database, admin password, public URL; the rest optional, API keys generated), app bound to
  `127.0.0.1`, no demo data, no pack in the image, pinned images, API docs off (`DOCS_ENABLED`), AI really off without a key.
- Database, two routes: the hospital's SQL Server via `DB_CONNECTION_STRING` (optionally least privilege with
  `Database__AutoMigrate=false` and the idempotent `deploy/sql/rtcareflow-migrations.sql`, kept current by CI), or a SQL container
  (profile `db`, Express by default).
- Hardening: non-root uid 1654, `/health/ready`, forwarded headers from known proxies only, `Secure` cookie, fail-closed keys and
  demo defaults (`Security__AllowDemoDefaults`), hospital CA from `./certs`, log rotation, no patient data in logs.
- Accounts: forced password change on first login and after an admin reset, 12-character minimum, session revocation (deactivation,
  password change), idle timeout (`IDLE_TIMEOUT_MINUTES`). LDAP is not implemented and refuses to start if enabled.
- Data safety: soft delete and restore with `series.delete` (reason in the event log), edit-conflict protection (`rowversion`, 409),
  append-only event log.
- Optional AI: Gemini key, or a local model (profile `local-ai`), local Whisper dictation (profile `whisper`).
- CI: build, tests, lint, OpenAPI and migration-script freshness on every pull request.

**Verified** (30 Nov 2026, fresh clone of `main`, commands copied from NASAZENI.md)

- Route A against a separate SQL Server container: least-privilege login and database, `sqlcmd -I -b` migration script (twice,
  idempotent), start with `DB_AUTO_MIGRATE=false` (log: "schema is up to date"), `/health`, `/health/ready` 200, first login of `admin`,
  forced password change (old password then 401), creating a user (that user also has to change the password), CT intake by curl
  (202, record waits in Import; the demo key answers 401), `/api/docs` 404, `/fhir/r4/metadata` 200, restart and
  `up -d --build` keeps the session, container runs as uid 1654, no `ai`/`widgets`/`legacy` schema is created.
- Route B (SQL container): start, `/health/ready`, login, the guide's backup command (`.bak` copied out).
- All compose combinations in the guide (A/B x local model x GPU x `whisper`) pass `docker compose … config -q`.
- Hospital CA end to end (30 Nov 2026): ARIA https, SMTP STARTTLS and SQL with a CA-signed certificate from `./certs`, as uid 1654 (`tools/ca-test/`, see NASAZENI.md).
- Whole `tests/e2e` (demo path, dashboard date, ux) on the demo stack with `APP_TODAY=2026-09-11`: 26 passed, twice in a row.

**Not verified / known limits**

- AD/LDAP login is not implemented (local accounts only).
- The local LLM (Qwen3 30B-A3B) is weak and needs a GPU; without one the assistant is unusable. Not run in the final check (memory);
  the NVIDIA overlay was never run on a GPU host here.
- Nothing was tested on IIS (in-process); only Docker on Linux/macOS.
- The hospital CA is verified with a throwaway CA through the app's own ARIA, SMTP (STARTTLS) and SQL (`Encrypt=True;TrustServerCertificate=False`) connections, not with MOÚ's real CA and servers; implicit-TLS SMTP (465) is not supported.
- Route A least privilege **with** an AI key was not tried (the AI setup needs DDL rights).
- Read audit and data retention are a DPO decision; the app logs changes, not reads, and deletes nothing.
- Single app instance only; no HA. Reverse proxy, TLS and backups of route B are the hospital's job.
- `tests/e2e/ux` needs the demo pinned to the pack's date (`APP_TODAY=2026-09-11 docker compose up -d --build`, then
  `cd tests/e2e && npx playwright test`); unpinned we did not run it. The old `honest-tiles` failure was the spec: it read the tile's `–` loading placeholder as a number (the app's counts were right), now fixed.
- The FHIR facade is read-only, needs a logged-in user, and uses placeholder identifier systems (see [FHIR.md](FHIR.md)).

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
