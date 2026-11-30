# RT-CareFlow

### Radiotherapy care, coordinated.

RT-CareFlow is a workflow app for radiotherapy teams at Masarykův onkologický ústav. It replaces the Access-based
tracking of treatment series with a shared view of each patient's path from CT simulation through treatment start.

![Přehled sérií in table view, showing workflow status, deadlines, and treatment planning](docs/screenshots/readme-series-overview.png)

## What it does

- Tracks radiotherapy series and courses through CT, data download, contouring, planning, QA, R&V, and treatment start.
- Shows team work in the series overview (Přehled sérií), with table and Kanban views, assignments, due dates, history, and data issues.
- Receives CT simulation records through a REST API or CSV intake, then lets staff review and confirm them.
- Imports ARIA appointment data for the LU1–LU5 operations dashboard, including individual appointment rows through a REST API.
- Sends workflow updates to ARIA, with an outbox for delivery status and retries; handovers can also notify staff in-app or by email.
- Shows each person their own tasks and patients, a patient archive, statistics by machine, site and technique, and the
  LU1–LU5 machine load with a forecast of busy days.
- Lets an admin manage users, roles and permissions, code lists, and review the migration from Access.
- Offers a read-only FHIR R4 API (`/fhir/r4`, see [docs/FHIR.md](docs/FHIR.md)).
- Protects shared work: an admin can soft-delete and restore series and patients (with a reason, kept in the history), and a save
  that would overwrite a colleague's newer change is stopped with a prompt to reload.
- Local accounts with roles; passwords need 12 characters, an admin-set password must be changed at the next login, deactivating
  a user ends their session, and idle sessions time out. Active Directory login is not implemented yet.
- Includes a Fake ARIA service and Mailpit so the integration path can be demonstrated locally (demo only).
- Optional AI assistant that can work the app for you. Off by default and then really absent (no endpoints, no UI, no database
  schema). Switch it on with a Gemini key (page data goes to Google) or with a local model (profile `local-ai` of `compose.yml`)
  (nothing leaves the server, but the model is weak and needs a GPU); dictation can run on a local Whisper. See
  [docs/NASAZENI.md](docs/nasazeni/ai.md).

## Run the demo

**Requirements:** Docker Compose and the MOÚ challenge pack extracted into `07-rt-careflow/`.

```sh
docker compose -f docker-compose.yml up --build   # plain `docker compose` would pick compose.yml, the production file
```

Open [http://localhost:8080](http://localhost:8080) and sign in with `fyzik`, `lekar`, or `admin`. The demo password is
`Demo123!` (never use the demo with real patients). To see the series as the pack's September 2026 snapshot, start it with
`APP_TODAY=2026-09-11 docker compose -f docker-compose.yml up --build`; otherwise "today" is the real date.

| Service | Address |
| --- | --- |
| RT-CareFlow app and API | [localhost:8080](http://localhost:8080) |
| API explorer (after login) | [localhost:8080/api/docs](http://localhost:8080/api/docs) |
| Fake ARIA request console | [localhost:8090](http://localhost:8090) |
| Mailpit | [localhost:8025](http://localhost:8025) |

The optional AI assistant needs `AI_API_KEY` in a git-ignored `.env` file beside `docker-compose.yml`. The rest of the
demo runs without it (and without the key the assistant is absent).

## Nasazení v nemocnici (deploying at the hospital)

A real installation (empty database, your ARIA and SMTP, no demo accounts, no AI unless you switch it on) uses `compose.yml`
and a ready-made image from `ghcr.io/ploca14/rtcareflow`; nothing is built. Only three settings are required: the database
(the hospital's own SQL Server in `DB_CONNECTION_STRING`, or `COMPOSE_PROFILES=db` + `DB_PASSWORD` for a SQL container),
`ADMIN_PASSWORD` and `PUBLIC_URL`. ARIA, SMTP and the AI assistant are optional; the CT intake and ARIA ingest keys are generated.

```sh
mkdir rtcareflow && cd rtcareflow
curl -fLO https://raw.githubusercontent.com/ploca14/hjb-2026/main/compose.yml
curl -fL https://raw.githubusercontent.com/ploca14/hjb-2026/main/.env.example -o .env
nano .env                                  # fill in the three lines on top
docker compose pull && docker compose up -d
```

One-page quick start in Czech: **[docs/NASAZENI.md](docs/NASAZENI.md)**. It links to separate pages in
[docs/nasazeni/](docs/nasazeni/) for the database (least privilege, DBA script), the HTTPS proxy, ARIA and the CT
simulator, the hospital CA, the Access import, AI / local model / dictation, backups and updates, troubleshooting and
known limits. All settings: [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

## Development

The app is a .NET 10 ASP.NET Core monolith with SQL Server and a React + TypeScript SPA. For local development, start
the database and Mailpit, then run the backend and frontend separately:

```sh
docker compose -f docker-compose.yml up -d db mailpit

# In one terminal (the .NET 10 SDK is in ~/.dotnet)
export DOTNET_ROOT="$HOME/.dotnet" PATH="$HOME/.dotnet:$PATH"
dotnet run --project src/RtCareFlow.App

# In another terminal
cd web
npm install
npm run dev
```

The app runs at [localhost:5080](http://localhost:5080); the Vite frontend runs at [localhost:5173](http://localhost:5173).

## Project map

| Path | Contents |
| --- | --- |
| `src/RtCareFlow.App/` | API, workflow, database, intake, ARIA integrations, and dashboard |
| `src/RtCareFlow.FakeAria/` | Local ARIA simulator |
| `web/` | React application |
| `tests/` | .NET tests and Playwright (demo path, `ux/` specs; see [AGENTS.md](AGENTS.md)) |
| `deploy/` | `sql/` idempotent migration script for a DBA, `local-ai/` proxy config |
| `docker-compose.yml`, `compose.yml` | demo (`docker compose -f docker-compose.yml up --build`), production (image from GHCR, profiles db / whisper / local-ai); `docker-compose.rpi.yml` arm64 demo |
| `docs/FHIR.md` | Read-only FHIR R4 facade |
| `docs/PROGRESS.md` | Current status, what is verified, known limits |
| `docs/ARCHITECTURE.md` | System layout and request flow |
| `docs/CONTRACTS.md` | API, entity, event, and permission contracts |
| `docs/NASAZENI.md`, `docs/nasazeni/` | Server quick start and detail pages (Czech) |
| `docs/DEPLOYMENT.md` | Runtime configuration and integration examples |

For detailed commands, test instructions, demo logins, and integration configuration, see [AGENTS.md](AGENTS.md) and
the [deployment guide](docs/DEPLOYMENT.md).
