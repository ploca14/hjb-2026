# Deployment

RT-CareFlow is one ASP.NET Core container (API + SPA + background jobs) plus SQL Server. In the demo, compose also
runs a simulated ARIA (`fake-aria`) and Mailpit (SMTP catcher).

## Quick start

1. Use a checkout that includes the MOÚ challenge pack in `./07-rt-careflow/`. The app reads its legacy scripts
   and `PatientActivity.csv`, and fake ARIA seeds its patients and appointments from it.
2. `docker compose up --build`
3. Open http://localhost:8080 and log in as `fyzik`, `lekar` or `admin` (password `Demo123!`).

| Service | URL |
| --- | --- |
| App + API explorer | http://localhost:8080, http://localhost:8080/api/docs |
| Fake ARIA console (live requests, fail-mode toggle) | http://localhost:8090 |
| Mailpit | http://localhost:8025 |
| SQL Server | localhost:1433 (`sa` / `RtCareFlow!2026`) |

Host ports can be changed with `APP_PORT`, `ARIA_PORT`, `MAILPIT_PORT`, `MAILPIT_SMTP_PORT`, `DB_PORT`.

## Configuration

Every setting is an environment variable `Section__Key` (or `appsettings.json` `Section:Key`). Relative paths are
resolved against the repository root when running from a checkout, else against the working directory; in
containers use absolute paths (compose does).

### Core

| Variable | Default | Meaning |
| --- | --- | --- |
| `ConnectionStrings__Default` | local SQL Server, db `RtCareFlow` | SQL Server connection string |
| `App__Today` | (empty = real date) | Fixed "today" for lateness, e.g. `2026-09-14` (the pack data is from September 2026) |
| `Seed__DemoPassword` | `Demo123!` | Password of the seed users |
| `Seed__DemoForecast` | `true` | After the legacy demo import, seed 12 unplanned LU4 courses for the machine-group rebalancing demo. Set to `false` before first startup to skip them. |
| `Legacy__ScriptsPath` | – | Folder with the pack's T-SQL fill scripts (lane A) |
| `Legacy__DemoNames` | `true` | Demo only: at startup, replace the pack's anonymised surnames (Kowalski, "K-anonym", …) with Czech ones from `src/RtCareFlow.App/Legacy/DemoNames.json`; the pack files stay untouched, names edited in the app are kept |

### Login / LDAP (lane B, off by default)

| Variable | Meaning |
| --- | --- |
| `Auth__Ldap__Enabled` | `true` = try LDAP/AD bind first, then local accounts |
| `Auth__Ldap__Url` | e.g. `ldaps://dc01.mou.local:636` |
| `Auth__Ldap__UserDnFormat` | bind DN template, e.g. `{0}@mou.local` |
| `Auth__Ldap__SearchBase` | e.g. `DC=mou,DC=local` |
| `Auth__Ldap__GroupRoleMap__<groupDN>` | AD group → role code (`Physician`, `MedicalPhysicist`, `Admin`) |

### CT intake (lane D)

| Variable | Default | Meaning |
| --- | --- | --- |
| `Intake__ApiKeys__<system>` | none; `ct-sim` = `demo-ct-key` only in Development or with `Security__AllowDemoDefaults=true` (the demo compose sets it). Production with no key answers 401 | API key per calling system; the key name is stored as `SourceSystem` |
| `Intake__Folder` | `./data/intake` | Watched folder for `*.csv` batches; creates `processed/` and `failed/` inside |
| `Intake__PollSeconds` | `5` | Folder scan interval |
| `Intake__WatcherEnabled` | `true` | Turn the folder watcher off (e.g. on a second instance) |

API: `POST /api/v1/ct-simulations` with header `X-Api-Key` (optional `X-Request-Id`), body as `pacient.json`:

```sh
curl -X POST http://localhost:8080/api/v1/ct-simulations -H 'X-Api-Key: demo-ct-key' \
  -H 'Content-Type: application/json' \
  -d '{"patientId":"8611156316","lastName":"Bondarenko","firstName":"Jitka","courseId":"C2.1","ctSimDate":"2026-09-17"}'
# → 202 {"intakeId":1,"status":"Pending","proposal":"NewPatientAndSeries","replayed":false}
```

CSV batch: header `PatientId,LastName,FirstName,CourseId,CtSimDate` (separated by `,` or `;`, detected from the header), dates `dd.MM.yyyy`, UTF-8. Nothing is created
until a user confirms the record in the Import screen. Repeated data is idempotent (SHA-256 of birth number,
course code and CT date).

### ARIA (lane D)

| Variable | Default | Meaning |
| --- | --- | --- |
| `Aria__BaseUrl` | `http://localhost:5090` | ARIA Access host; requests go to `{BaseUrl}/Gateway/Service.svc/interop/rest/Process` |
| `Aria__ApiKey` | `demo-aria-key` (Development / `Security__AllowDemoDefaults=true` only; otherwise empty) | `ApiKey` header |
| `Aria__UserName`, `Aria__Password` | `rtcareflow` (same rule as the key) | Basic authentication (Shared Framework user with Import/Export rights) |
| `Aria__AreaName` | `RT-CareFlow` | `AreaName` sent with each update (tracking in ARIA) |
| `Aria__TimeoutSeconds` | `15` | HTTP timeout |
| `Aria__BatchFolder` | `./data/aria-out` | Physicist assignments as CSV, one file per message |

Physician (contouring) assignments go to ARIA via `UpdateDoctorAssignedToPatientRequest` (`DoctorId` =
`User.ExternalId`, fallback `RTCF{userId}`; fill the real ARIA doctor IDs in the user admin). Physicist assignments
(data download, planning) are written as batch files for ARIA's file import.

The fake ARIA uses the same `Aria__ApiKey/UserName/Password` plus `FakeAria__PackPath` (pack root),
`FakeAria__MinLatencyMs`/`MaxLatencyMs` (200/800), `FakeAria__AutoRegisterBirthNumbers` (true: unknown 9–10 digit
patient IDs are created on first update, as the CT simulator would), `FakeAria__HospitalName` (`MOU`),
`FakeAria__DepartmentName` (`Radioterapie`). Fail mode: button on the console, or
`curl -X POST 'http://localhost:8090/api/fail-mode?enabled=true'` (`GET` shows the state).

### Outbox, e-mail, notifications, jobs (lane D)

| Variable | Default | Meaning |
| --- | --- | --- |
| `Outbox__Enabled` | `true` | Background sender (ARIA, batch files, e-mail) |
| `Outbox__PollSeconds` | `2` | Sender interval |
| `Outbox__MaxAttempts` | `10` | Then the message is `Dead` (retry by hand: `POST /api/outbox/{id}/retry`) |
| `Outbox__BaseDelaySeconds`, `Outbox__MaxDelaySeconds` | `5`, `300` | Backoff `2^attempts × base`, capped |
| `Smtp__Host`, `Smtp__Port` | `localhost`, `1026` | SMTP server (compose: `mailpit:1025`) |
| `Smtp__From` | `rtcareflow@mou.local` | Sender address |
| `Smtp__UserName`, `Smtp__Password`, `Smtp__EnableSsl` | – | For a real relay |
| `Email__LinkBaseUrl` | `http://localhost:8080` | Public URL used in e-mail links (`/series/{id}`) |
| `Jobs__Enabled` | `true` | Daily deadline check |
| `Jobs__DeadlineCheckTime` | `07:00` | Local time of the daily check; manual run: `POST /api/admin/jobs/deadline-check` |

Hand-overs go out as an e-mail and/or an in-app notification (bell in the app shell); each user chooses in the bell
panel (default both). Missed deadlines show in the bell per step and arrive by e-mail as one summary per user each
morning (`Jobs__DeadlineCheckTime`). Neither carries a birth number or a patient name. E-mail
recipients are `User.Email` (fallback `{userName}@rtcareflow.local`), so set real addresses in the user admin.

### LU dashboard (lane D)

| Variable | Default | Meaning |
| --- | --- | --- |
| `Dashboard__PatientActivityPath` | `07-rt-careflow/6. pacienti LU/PatientActivity.csv` (compose: `PATIENT_ACTIVITY_CSV`) | ARIA appointment export. Demo with days over the new-patient cap: `node tools/demo/busy-new-patients.mjs` writes `data/demo/PatientActivity.csv` (pack + 24 synthetic "DEMO" patients); compose: `PATIENT_ACTIVITY_CSV=/data/demo/PatientActivity.csv` |
| `Dashboard__ActivityLookupPath` | `ActivityNameENU.csv` next to it | Activity code list |
| `Dashboard__UploadFolder` | `./data/aria-activity` | Export uploaded in **Import → ARIA**; used instead of `PatientActivityPath` while it exists, replaced files go to `archive/` (last 10) |
| `Dashboard__Forecast__NewPatientLimit` | `5` (compose: `NEW_PATIENTS_PER_DAY` in `.env`) | Soft cap: new patients one machine handles per day; above it the forecast warns ("náročný den") |
| `Dashboard__Forecast__MachineNewPatientLimit__<machine>` | – | The cap for one machine, e.g. `…__LU4=3` |
| `Dashboard__Forecast__NewPatientActivities__<n>` | `1_New Start` | Activities that count as a new patient (`__0`, `__1`, …) |

The file is re-read when it changes, so a nightly export can simply overwrite it (the uploaded one if there is one,
else `PatientActivityPath`). Columns are found by name (`AppointmentDateTime`, `ActivityNameENU`, `DimPatientID`,
`AppointmentStatus`, `MachineId`, optional `ActivityStartDateTime`/`ActivityEndDateTime`; ARIA's `…1` twins such as
`ActivityNameENU1` work too), separator `,` or `;`. "Vrátit data ze zadání" on the ARIA tab removes the upload.

ARIA can send a complete UTF-8 export (up to 50 MB) as a `text/csv` request body. Set the API key via
`Dashboard__ApiKeys__aria` (compose: `ARIA_INGEST_API_KEY`).

```sh
curl -X POST http://localhost:8080/api/v1/dashboard/patient-activities/csv \
  -H "X-Api-Key: ${ARIA_INGEST_API_KEY}" \
  -H 'Content-Type: text/csv' \
  --data-binary @PatientActivity.csv
```

A successful upload returns `202 Accepted` with the imported and skipped row counts and the appointment date range.
It replaces the active dashboard export. Appointments from the single-row JSON endpoint are still included.
An unreadable export returns `400 Bad Request` and leaves the active export in place.

### Local dictation (AI, optional)

Dictation in the assistant normally uses the browser's speech service (Chrome, Edge, Safari: audio goes to Google,
Microsoft or Apple) or Gemini Live (Firefox). To keep all audio inside the hospital, point the app at a
speech-to-text server with the OpenAI API (`POST {TranscribeUrl}/v1/audio/transcriptions`: speaches /
faster-whisper-server, whisper.cpp server with `--inference-path /v1/audio/transcriptions`, LocalAI, vLLM). The
browser sends WAV to `POST /api/ai/transcribe` (permission `series.read`), the app forwards it as multipart
(`file`, `model`, `language=cs`, `response_format=json`, optional `prompt` with the step and staff names) and returns
`{ "text": … }`. `503` when `Ai__TranscribeUrl` is empty, `502` when the server fails. Audio and text are never logged.

| Variable | Default | Meaning |
| --- | --- | --- |
| `Ai__TranscribeUrl` | (empty) | Base address of the speech-to-text server, e.g. `http://whisper:8000` (no `/v1`). Empty = endpoint answers 503. |
| `Ai__TranscribeModel` | `Systran/faster-whisper-small` (prod compose: `deepdml/faster-whisper-large-v3-turbo-ct2`) | Model name sent to the server |
| `VITE_DICTATION` (build arg) | (empty) | `local` = the UI dictates **only** through `/api/ai/transcribe` (no Web Speech API, no Gemini). Empty = browser speech service / Gemini. Baked in at build time. |

In `docker-compose.prod.yml` set `TRANSCRIBE_URL` (and optionally `TRANSCRIBE_MODEL`) in `.env.prod`; it feeds all
three (`VITE_DICTATION=local` is set whenever `TRANSCRIBE_URL` is non-empty, so changing it needs `up --build`). The
optional `whisper` service (compose profile `whisper`, image `ghcr.io/speaches-ai/speaches:0.9.0-rc.3-cpu`, model
cache in volume `whisper-cache`, not published on the host) is a ready server for `TRANSCRIBE_URL=http://whisper:8000`:
`docker compose -f docker-compose.prod.yml --env-file .env.prod --profile whisper up -d --build`. While speaking the
UI re-transcribes the audio so far every ~2.5 s (up to 60 s of audio, one request at a time) for interim text and
transcribes the whole recording on stop.

## Folders and backups

| Path (container) | Content | Back up? |
| --- | --- | --- |
| SQL Server database `RtCareFlow` (volume `db-data`) | everything: patients, series, event log, intake history, outbox | **yes**, daily |
| `/data/intake/processed`, `/data/intake/failed` | received CSV batches (failed ones wait for retry) | yes (audit), rotate after N days |
| `/data/aria-out` | batch files for ARIA (ARIA's import should move/delete them) | no |
| `/data/aria-activity` | uploaded ARIA appointment export + `archive/` | yes |
| `/pack` | read-only challenge pack (demo only; the production image does not contain it) | no |
| `/certs` | optional hospital CA bundle(s), `*.crt` / `*.pem`, mounted read-only | no |

Database backup (from the host, compose):

```sh
docker compose exec db /opt/mssql-tools18/bin/sqlcmd -C -S localhost -U sa -P "$DB_PASSWORD" \
  -Q "BACKUP DATABASE RtCareFlow TO DISK='/var/opt/mssql/backup/rtcareflow.bak' WITH INIT, COMPRESSION"
docker compose cp db:/var/opt/mssql/backup/rtcareflow.bak ./backup/
```

`docker-compose.prod.yml` runs SQL Server Express, which has no backup compression: drop `, COMPRESSION` there.

Restore with `RESTORE DATABASE RtCareFlow FROM DISK=… WITH REPLACE` while the app is stopped. In production use the
hospital's SQL Server with its standard backup plan (full daily + log backups) instead of the container.

## Production notes

`docker-compose.prod.yml` (with `.env.prod` from `.env.prod.example`) applies the points below: no demo data, fake
ARIA, Mailpit or AI key, a login page without the demo accounts (`VITE_DEMO_LOGIN=false` build arg), every secret
required, and the app bound to `127.0.0.1`. Step-by-step guide: [NASAZENI.md](NASAZENI.md) (Czech).

- Put the app behind the hospital's reverse proxy with TLS; set `Email__LinkBaseUrl` to the public URL.
- Replace the demo API key and ARIA credentials (env vars or secrets), point `Aria__BaseUrl` at the real ARIA Access
  gateway (`https://<host>:55051`), and remove `fake-aria` and `mailpit` from compose.
- Run a single app instance (background jobs are in-process); a second instance needs `Intake__WatcherEnabled=false`,
  `Outbox__Enabled=false`, `Jobs__Enabled=false`.
- Logs contain IDs only, never patient names or birth numbers.
- **API docs:** `/openapi/{doc}.json` and `/api/docs` (Scalar) are mapped only when `Docs__Enabled` is true (default:
  true in Development, false otherwise; compose: `DOCS_ENABLED=true`). Outside Development they require a login.
  `/fhir/r4/metadata` stays anonymous, as FHIR expects. `dotnet build` still writes `web/openapi.json` (CI checks
  it); that does not need the routes.
- **Hospital CA:** the image sets `SSL_CERT_DIR=/etc/ssl/certs:/certs` and compose mounts `./certs:/certs:ro`, so every
  `*.crt` / `*.pem` there is trusted in addition to the system roots (ARIA `https://<host>:55051`, `Smtp__EnableSsl`,
  SQL `Encrypt=True`). .NET reads the folder itself, so the non-root user (uid 1654) needs no `update-ca-certificates`.
  Restart the app after changing the files. Files must be PEM or DER certificates, not keys.
- **Images:** the production image (default target) contains no pack and no demo data. The activity code list of the LU
  dashboard is embedded in the assembly (`Dashboard/ActivityNameENU.csv`); `Dashboard__ActivityLookupPath` overrides it
  with a file. Hosts without a checkout to bind-mount (Coolify, `docker-compose.rpi.yml`) build the `demo` target
  (`target: demo` in compose, or `docker build --target demo`), which bakes in `/pack` and `/demo-data`.
- **Updating pinned images:** the Dockerfile and `docker-compose.prod.yml` pin patch versions (`dotnet/aspnet`,
  `dotnet/sdk`, `node`, `mssql/server:2022-CU28-ubuntu-22.04`, `speaches`). To update, pick a newer tag
  (`curl -s https://mcr.microsoft.com/v2/mssql/server/tags/list`, Docker Hub for node), change it in both files where
  it appears, and rebuild with `up -d --build`. For an immutable pin append `@sha256:<digest>` from
  `docker buildx imagetools inspect <image>:<tag>`. Keep the `dotnet/aspnet` and `sdk` patch versions in step with the
  `Microsoft.*` 10.0.x package versions and `global.json`. A SQL Server CU upgrade runs on start; back up first.
