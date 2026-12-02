# Deployment

RT-CareFlow is one ASP.NET Core container (API + SPA + background jobs) plus SQL Server. In the demo, compose also
runs a simulated ARIA (`fake-aria`) and Mailpit (SMTP catcher).

## Quick start

1. Use a checkout that includes the MOÚ challenge pack in `./07-rt-careflow/`. The app reads its legacy scripts
   and `PatientActivity.csv`, and fake ARIA seeds its patients and appointments from it.
2. `docker compose up --build`
3. Open http://localhost:8080 and log in as `fyzik`, `lekar` or `admin` (password `Demo123!`; the demo compose sets `Seed__DemoUsers=true`).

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
| `ConnectionStrings__Default` | none in Production (the demo compose and `appsettings.Development.json` set one) | SQL Server connection string; the app refuses to start without it. Use `Encrypt=True` against a hospital server |
| `Database__AutoMigrate` | `true` | `false` = never run EF migrations; the DBA applies `deploy/sql/rtcareflow-migrations.sql` (idempotent, `sqlcmd -I`) and the login needs only `db_datareader` + `db_datawriter` + `EXECUTE`. At startup the app still checks the schema is at the latest migration (else one critical log line and exit) and still seeds reference data, the admin permission grant, accounts and machine ARIA ids. With `true` the login needs `db_owner`. |
| `App__Today` | (empty = real date) | Fixed "today" for lateness, e.g. `2026-09-14` (the pack data is from September 2026) |
| `Seed__DemoPassword` | none | Initial password of `admin` (min. 12 characters; `ADMIN_PASSWORD` in `.env`). Without it the app refuses to start while `admin` does not exist. No built-in default. With `Seed__DemoUsers=true` the same password is given to the demo accounts and the length rule is skipped. |
| `Seed__DemoUsers` | `false` (`true` in Development and the test host) | Also create `fyzik` and `lekar` (demo accounts, display name "Demo Admin"), and bind them to the legacy people `Fyzik:16` / `Lekar:16` during the import (`Legacy__DemoUsers__<login>` overrides). The demo compose sets it. Without it only `admin` ("Správce") exists and must change its password at the first login. |
| `Seed__DemoForecast` | `false` | After the legacy demo import, seed 12 unplanned LU4 courses for the machine-group rebalancing demo. On in Development and the demo compose. |
| `Legacy__ScriptsPath` | – | Folder with the pack's T-SQL fill scripts (lane A). The import creates the `legacy` schema (DDL): run that first start as `db_owner`. |
| `Legacy__DemoNames` | `false` | Demo only: at startup, replace the pack's anonymised surnames (Kowalski, "K-anonym", …) with Czech ones from `src/RtCareFlow.App/Legacy/DemoNames.json`; the pack files stay untouched, names edited in the app are kept. On in Development and the demo compose. |

### Login and sessions

Local accounts only (no AD/LDAP). Passwords need at least 12 characters everywhere (admin screens, seed, self-service change). An admin
setting or resetting a password makes the person change it at the next login (`User.MustChangePassword`): until then the API
answers 403 `PasswordChangeRequired` to everything except `GET /api/auth/me`, `POST /api/auth/password` and logout.
Deactivating a user or changing a password rotates the security stamp; the cookie is validated against the database on
every request, so the next request of a deactivated user or an old session gets 401.

| Variable | Default | Meaning |
| --- | --- | --- |
| `Auth__IdleTimeoutMinutes` | `30` | Sliding idle timeout of the login cookie |
| `Auth__KeysPath` | `data/keys` (compose: `/data/keys`) | Data Protection key ring (signs the login cookies). Must be owned by the app user (uid 1654 in the container) and `chmod 700`; plain files unless one of the two options below applies. Defence in depth: the keys protect cookies, not patient data. |
| `Auth__KeysCertificatePath`, `Auth__KeysCertificatePassword` | – | PKCS#12 file that encrypts the key ring at rest (`KEYS_CERT_PATH`, `KEYS_CERT_PASSWORD` in `.env.prod`). On Windows, DPAPI is used automatically when no certificate is set. |
| `Auth__Ldap__Enabled` | `false` | **Not implemented yet**: `true` makes the app refuse to start ("LDAP login is not implemented yet"). Active Directory login follows once MOÚ provides a test account. |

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

### AI assistant (`Features/Ai`)

Off in `compose.yml` unless `AI_API_KEY` is set and the image is an `-ai` variant (that sends page data to Google Gemini). The compose
profile `local-ai` runs it on a **local model** instead, so no data leaves the server.

**What "off" means.** Without `Ai__ApiKey` the server maps none of the assistant: `/api/ai/google/*` (Gemini proxy and
live relay) and `/api/ai/widgets/*`, `/api/ai/dashboard/*` answer `404`, and the widget setup never runs, so the database
gets no `ai` or `widgets` schema and no `widget_reader` user. The web build with `VITE_AI` not `on` has no assistant bar,
no "Moje nástěnka" menu item, and `/ai/dashboard` redirects to the home page. `/api/ai/transcribe` is a separate switch:
it exists only when `Ai__TranscribeUrl` is set (local dictation works without the assistant).

| Variable | Where | Meaning |
| --- | --- | --- |
| `AI_API_KEY` | `.env` → `Ai__ApiKey` | Gemini key: turns the assistant on in the server. The UI part is in the image: use `RTCF_VERSION=<ver>-ai` |
| `VITE_AI` (build arg) | release workflow, `compose.yml` (`--build`) | `on` shows the assistant UI; anything else hides it. Baked in per image: `<ver>` has it off, `<ver>-ai` and `<ver>-ai-local` on. Dev server and the demo compose leave it unset = on |
| `TRANSCRIBE_URL` | `.env` → `Ai__TranscribeUrl` (UI: image `<ver>-ai-local` has `VITE_DICTATION=local`) | Local dictation (below) |

`VITE_*` values are baked into the web bundle at build time, hence the image variants (`<ver>`, `<ver>-ai`, `<ver>-ai-local`,
chosen with `RTCF_VERSION`). A stale `AI_API_KEY` left in `.env` keeps the assistant's server side (and its Gemini traffic) on:
remove it to switch off.

If the database **already ran** the widget setup before AI was switched off, drop what it left behind (never done
automatically; the `ai` tables hold only saved widgets and dashboard layouts, check them first):

```sql
-- run in the RtCareFlow database
DECLARE @sql nvarchar(max) = N'';
SELECT @sql += N'DROP VIEW [widgets].' + QUOTENAME(name) + N';' FROM sys.views WHERE schema_id = SCHEMA_ID('widgets');
SELECT @sql += N'DROP TABLE [ai].' + QUOTENAME(name) + N';' FROM sys.tables WHERE schema_id = SCHEMA_ID('ai');
EXEC sp_executesql @sql;
IF SCHEMA_ID('widgets') IS NOT NULL DROP SCHEMA [widgets];
IF SCHEMA_ID('ai') IS NOT NULL DROP SCHEMA [ai];
IF EXISTS (SELECT 1 FROM sys.database_principals WHERE name = 'widget_reader') DROP USER [widget_reader];
```

To switch the assistant on with the local model:

```sh
# .env: COMPOSE_PROFILES=local-ai  RTCF_VERSION=1.0.0-ai-local  AI_BASE_URL=http://llm-proxy:4000/  AI_API_KEY=sk-rtcareflow-local
docker compose up -d
# NVIDIA GPU: a compose.override.yml giving `ollama` deploy.resources.reservations.devices [{driver: nvidia, count: all, capabilities: [gpu]}]
```

It adds three services: `ollama` (model server, models in the `ollama-models` volume), `llm-pull` (one-shot, downloads
`LLM_MODEL`, needs internet once) and `llm-proxy` ([LiteLLM](https://docs.litellm.ai/), config inline in
`compose.yml` under `configs`). The app talks to the proxy through the same `/api/ai/google/...` gateway as with
Gemini: the proxy accepts Gemini-format `generateContent` / `streamGenerateContent` (tools, SSE) and maps the three
model names the app asks for (`gemini-3.8-flash`, `gemini-3.5-flash-lite`, `gemini-4-hydrogen`) to `LLM_MODEL`.

| Variable (`.env`) | Default | Meaning |
| --- | --- | --- |
| `LLM_MODEL` | `qwen3:30b-a3b-instruct-2507-q4_K_M` | Ollama model tag, used for all three roles. Needs tool calling. About 19 GB RAM/VRAM. Smaller: `qwen3:4b-instruct-2507-q4_K_M` (about 4 GB, weak). Larger: `gpt-oss:120b` (about 65 GB, one 80 GB GPU). After changing it run `docker compose … up -d` again (the pull step runs once more) |
| `LLM_CONTEXT` | `32768` | Context window in tokens (`OLLAMA_CONTEXT_LENGTH`). One assistant request is about 15 k tokens, so keep it at 16384 or more; memory use grows with it |
| `LLM_TIMEOUT_SECONDS` | `300` | Build arg `VITE_AI_IDLE_SECONDS`: how long the assistant waits for the model's first output before giving up (Gemini default: 45). Rebuilds the web bundle |
| `LLM_OLLAMA_URL` | `http://ollama:11434` | Use an Ollama that already runs elsewhere (then `docker compose … up -d --no-deps` the other services, or ignore the bundled `ollama`) |
| `LLM_PROXY_KEY` | `sk-rtcareflow-local` | Shared secret between the app (`Ai__ApiKey`) and the proxy. The proxy is not published on the host, so the default is fine |

The overlay sets `Ai__BaseUrl=http://llm-proxy:4000/`, `Ai__ApiKey` and the build args `VITE_AI=on` and
`VITE_AI_IDLE_SECONDS`, so the assistant appears without `AI_API_KEY`. Dictation is separate (see `docs/nasazeni/ai.md`).
Without a GPU the assistant is practically unusable: a CPU processes the ~15 k-token prompt at a few tokens per second.

Against Google the gateway sends an assistant stream once more when it stays silent for 10 s (Gemini sometimes takes
25–35 s for a request it usually starts in 2–5 s). It does this only before anything reaches the browser. With any
other `Ai__BaseUrl` (the local model) it is off. `Ai__SlowStartRetrySeconds` overrides the wait (`0` = off).

### Local dictation (AI, optional)

Dictation in the assistant normally uses the browser's speech service (Chrome, Edge, Safari: audio goes to Google,
Microsoft or Apple) or Gemini Live (Firefox). To keep all audio inside the hospital, point the app at a
speech-to-text server with the OpenAI API (`POST {TranscribeUrl}/v1/audio/transcriptions`: speaches /
faster-whisper-server, whisper.cpp server with `--inference-path /v1/audio/transcriptions`, LocalAI, vLLM). The
browser sends WAV to `POST /api/ai/transcribe` (permission `series.read`), the app forwards it as multipart
(`file`, `model`, `language=cs`, `response_format=json`, optional `prompt` with the step and staff names) and returns
`{ "text": … }`. `404` when `Ai__TranscribeUrl` is empty (not mapped), `502` when the server fails. Audio and text are never logged.

| Variable | Default | Meaning |
| --- | --- | --- |
| `Ai__TranscribeUrl` | (empty) | Base address of the speech-to-text server, e.g. `http://whisper:8000` (no `/v1`). Empty = `/api/ai/transcribe` is not mapped (404). |
| `Ai__TranscribeModel` | `Systran/faster-whisper-small` (prod compose: `deepdml/faster-whisper-large-v3-turbo-ct2`) | Model name sent to the server |
| `VITE_DICTATION` (build arg) | (empty) | `local` = the UI dictates **only** through `/api/ai/transcribe` (no Web Speech API, no Gemini). Empty = browser speech service / Gemini. Baked in at build time. |

In `.env` set `TRANSCRIBE_URL` (and optionally `TRANSCRIBE_MODEL`) and use the `-ai-local` image (it has
`VITE_DICTATION=local` built in). The
optional `whisper` service (compose profile `whisper`, image `ghcr.io/speaches-ai/speaches:0.9.0-rc.3-cpu`, model
cache in volume `whisper-cache`, not published on the host) is a ready server for `TRANSCRIBE_URL=http://whisper:8000`:
`COMPOSE_PROFILES=whisper` in `.env`, then `docker compose up -d`. While speaking the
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
mkdir -p backup
docker compose exec db mkdir -p /var/opt/mssql/backup
docker compose exec db sh -c '/opt/mssql-tools18/bin/sqlcmd -C -S localhost -U sa -P "$MSSQL_SA_PASSWORD" \
  -Q "BACKUP DATABASE RtCareFlow TO DISK=N'"'"'/var/opt/mssql/backup/rtcareflow.bak'"'"' WITH INIT, COMPRESSION"'
docker compose cp db:/var/opt/mssql/backup/rtcareflow.bak ./backup/
```

`compose.yml` (profile `db`) runs SQL Server Express, which has no backup compression: drop `, COMPRESSION` there.

Restore with `RESTORE DATABASE RtCareFlow FROM DISK=… WITH REPLACE` while the app is stopped. In production use the
hospital's SQL Server with its standard backup plan (full daily + log backups) instead of the container.

## Production notes

`compose.yml` (with `.env` from `.env.example`) applies the points below: no demo data, fake
ARIA, Mailpit or AI key, a login page without the demo accounts (`VITE_DEMO_LOGIN=false` build arg), only three required
settings (database, `ADMIN_PASSWORD`, `PUBLIC_URL`; the app names a missing one in its log and stops), generated CT intake and ARIA
keys, and the app bound to `127.0.0.1`. Optional parts that are not configured degrade: no `ARIA_*` = ARIA messages wait in the
outbox as `Pending` with the note "ARIA není nastavena…" (nothing fails, they go out after the settings are added); no `SMTP_HOST` = no e-mails, in-app
notifications only. Empty `INTAKE_API_KEY` / `ARIA_INGEST_API_KEY` = random keys generated on the first start, kept in
`/data/api-keys.json` of the data volume and written once to the log (`docker compose logs app | grep "API key"`). Quick start and detail pages (Czech): [NASAZENI.md](NASAZENI.md), [nasazeni/](nasazeni/).

- Put the app behind the hospital's reverse proxy with TLS; set `Email__LinkBaseUrl` to the public URL. The proxy must send
  `X-Forwarded-Proto` and `X-Forwarded-For`; they are trusted only from loopback, the Docker bridge range (172.16.0.0/12) and
  `ForwardedHeaders__KnownProxies__0` (compose: `PROXY_IP`, default `127.0.0.1`), or a whole network via
  `ForwardedHeaders__KnownNetworks__0`. The login cookie is `Secure` only when the request arrived as HTTPS.
- **Health:** `GET /health` (process alive) and `GET /health/ready` (database reachable, 503 otherwise); the app container's
  healthcheck in `compose.yml` uses the latter. The image runs as uid 1654 (`app`), not root.
- **Demo defaults:** `Security__AllowDemoDefaults=true` (set only by the demo compose) re-enables the built-in `demo-ct-key` and
  `demo-aria-key`. Without it, production fails closed: no intake key = 401.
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
  Restart the app after changing the files (`docker compose … up -d app`). Files must be PEM or DER certificates, not keys.
  **Verified** (30 Nov 2026, prod compose with profile `db`, uid 1654, throwaway CA): ARIA over https (nginx TLS in
  front of the fake ARIA; `UpdateDoctorAssignedToPatientRequest` arrived, outbox `Sent`), SMTP with `Smtp__EnableSsl=true`
  (Mailpit with `MP_SMTP_TLS_CERT`/`KEY` and `MP_SMTP_REQUIRE_STARTTLS`; the hand-over e-mail arrived) and SQL Server with a
  CA-signed certificate (`mssql-conf` `network.tlscert`/`tlskey`) via `DB_CONNECTION_STRING` with
  `Encrypt=True;TrustServerCertificate=False` (`sys.dm_exec_connections.encrypt_option = TRUE`). Without the CA in `./certs`
  the outbox messages fail with `PartialChain` (the cause is now in `LastError`, also for SMTP) and SQL stays at "pre-login
  handshake" errors; with it, retry sends them. SMTP uses `System.Net.Mail.SmtpClient`: `EnableSsl` means explicit TLS
  (STARTTLS); implicit TLS (port 465) is not supported. The harness is `tools/ca-test/` (`gen-certs.sh`,
  `docker-compose.ca-test.yml`; overlay for `compose.yml`, test only). Not verified: MOÚ's real CA, ARIA gateway and relay; mTLS.
- **Images:** the production image (default target) contains no pack and no demo data. The activity code list of the LU
  dashboard is embedded in the assembly (`Dashboard/ActivityNameENU.csv`); `Dashboard__ActivityLookupPath` overrides it
  with a file. Hosts without a checkout to bind-mount (Coolify, `docker-compose.rpi.yml`) build the `demo` target
  (`target: demo` in compose, or `docker build --target demo`), which bakes in `/pack` and `/demo-data`.
- **Updating pinned images:** the Dockerfile and `compose.yml` pin patch versions (`dotnet/aspnet`,
  `dotnet/sdk`, `node`, `mssql/server:2022-CU28-ubuntu-22.04` (in `compose.yml`), `speaches`). To update, pick a newer tag
  (`curl -s https://mcr.microsoft.com/v2/mssql/server/tags/list`, Docker Hub for node), change it in both files where
  it appears, and rebuild with `up -d --build`. For an immutable pin append `@sha256:<digest>` from
  `docker buildx imagetools inspect <image>:<tag>`. Keep the `dotnet/aspnet` and `sdk` patch versions in step with the
  `Microsoft.*` 10.0.x package versions and `global.json`. A SQL Server CU upgrade runs on start; back up first.

## Access-led pilot

Set `Pilot__Mode=mirror` in `.env` and publish one complete Access `.accdb` snapshot to `Pilot__AccessFolder` (default `/data/access`). The app checks for replacements and refreshes every `Pilot__SyncMinutes` (default 60). The production image includes `mdb-export`.

For cut-over, stop writing in Access, publish the final snapshot, use **Načíst z Accessu teď**, check the result and data issues, and back up SQL Server. Review previously queued outbox messages before continuing. Remove `Pilot__Mode=mirror` and run `docker compose up -d app` to restore writes and resume integrations. See the [Czech pilot runbook](nasazeni/pilotni-provoz.md).
