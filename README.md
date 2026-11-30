# RT-CareFlow

### Radiotherapy care, coordinated.

RT-CareFlow is a workflow app for radiotherapy teams at Masarykův onkologický ústav. It replaces the Access-based
tracking of treatment series with a shared view of each patient's path from CT simulation through treatment start.

![RT-CareFlow series overview showing workflow status, deadlines, and treatment planning](docs/screenshots/readme-series-overview.png)

## What it does

- Tracks radiotherapy series and courses through CT, data download, contouring, planning, QA, R&V, and treatment start.
- Shows team work in an overview, Kanban board, and classic table, with assignments, due dates, history, and data issues.
- Receives CT simulation records through a REST API or CSV intake, then lets staff review and confirm them.
- Imports ARIA appointment data for the LU1–LU5 operations dashboard, including individual appointment rows through a REST API.
- Sends workflow updates to ARIA, with an outbox for delivery status and retries; handovers can also notify staff in-app or by email.
- Shows each person their own tasks and patients, a patient archive, statistics by machine, site and technique, and the
  LU1–LU5 machine load with a forecast of busy days.
- Lets an admin manage users, roles and permissions, code lists, and review the migration from Access.
- Offers a read-only FHIR R4 API (`/fhir/r4`, see [docs/FHIR.md](docs/FHIR.md)).
- Includes a Fake ARIA service and Mailpit so the integration path can be demonstrated locally.
- Demo only: an AI assistant that can work the app for you (needs a Gemini key; off in production).

## Run the demo

**Requirements:** Docker Compose and the MOÚ challenge pack extracted into `07-rt-careflow/`.

```sh
docker compose up --build
```

Open [http://localhost:8080](http://localhost:8080) and sign in with `fyzik`, `lekar`, or `admin`. The demo password is
`Demo123!`.

| Service | Address |
| --- | --- |
| RT-CareFlow app and API | [localhost:8080](http://localhost:8080) |
| API explorer | [localhost:8080/api/docs](http://localhost:8080/api/docs) |
| Fake ARIA request console | [localhost:8090](http://localhost:8090) |
| Mailpit | [localhost:8025](http://localhost:8025) |

The optional AI assistant needs `AI_API_KEY` in a git-ignored `.env` file beside `docker-compose.yml`. The rest of the
demo runs without it.

## Deploy to a server

For a real installation (empty database, your ARIA and SMTP, no demo accounts, no AI assistant) use
`docker-compose.prod.yml`:

```sh
cp .env.prod.example .env.prod   # fill in passwords, API keys, ARIA and SMTP
docker compose -f docker-compose.prod.yml --env-file .env.prod up -d --build
```

Step-by-step guide in Czech, with reverse proxy, first users, Access import, connecting the CT simulator and ARIA,
backups and troubleshooting: **[docs/NASAZENI.md](docs/NASAZENI.md)**.

## Development

The app is a .NET 10 ASP.NET Core monolith with SQL Server and a React + TypeScript SPA. For local development, start
the database and Mailpit, then run the backend and frontend separately:

```sh
docker compose up -d db mailpit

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
| `tests/` | .NET tests and Playwright demo flow |
| `docs/ARCHITECTURE.md` | System layout and request flow |
| `docs/CONTRACTS.md` | API, entity, event, and permission contracts |
| `docs/NASAZENI.md` | Server installation guide (Czech) |
| `docs/DEPLOYMENT.md` | Runtime configuration and integration examples |

For detailed commands, test instructions, demo logins, and integration configuration, see [AGENTS.md](AGENTS.md) and
the [deployment guide](docs/DEPLOYMENT.md).
