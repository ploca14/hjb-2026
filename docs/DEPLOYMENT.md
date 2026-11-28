# Deployment

_Lane D completes this document (environment variables, LDAP, SMTP, ARIA, folders, backups)._

## Quick start

1. Unzip the MOÚ challenge pack into `./07-rt-careflow/` (not in git; the app reads the legacy scripts and
   `PatientActivity.csv` from there).
2. `docker compose up --build`
3. Open http://localhost:8080 and log in as `fyzik`, `lekar` or `admin` (password `Demo123!`).

| Service | URL |
| --- | --- |
| App + API explorer | http://localhost:8080, http://localhost:8080/api/docs |
| Fake ARIA console | http://localhost:8090 |
| Mailpit | http://localhost:8025 |
| SQL Server | localhost:1433 (`sa` / `RtCareFlow!2026`) |

Host ports can be changed with `APP_PORT`, `ARIA_PORT`, `MAILPIT_PORT`, `DB_PORT`. All app settings are in
`docker-compose.yml` as environment variables (`Section__Key`).
