# Progress log

## Phase 0 – skeleton and contracts (orchestrator) – done

- Solution, monolith, fake ARIA, tests, web (Vite + React + TanStack Query + React Router + Tailwind + openapi-fetch).
- Entities, `AppDbContext`, first migration `Initial`, seed (step definitions, 3 roles, 3 demo users).
- Cookie login + permission policies work; all other endpoints are typed 501 stubs → `web/openapi.json` → `web/src/api/schema.d.ts`.
- Docs: ARCHITECTURE, CONTRACTS, LANES, AGENTS (CLAUDE.md → symlink).

| Lane | Status |
| --- | --- |
| A – Data | Phase 1 running (branch `lane/a-data`) |
| B – API | Phase 1 done (`afb81fc`), waiting to merge after A |
| C – Frontend | Phase 1 running (branch `lane/c-frontend`, MSW mocks) |
| D – Integrations | Phase 1 running (branch `lane/d-integrations`) |

**Last verified:** `dotnet build` ✅ · `dotnet test` ✅ (3) · `npm run build` ✅ · `npm run lint` ✅ · `docker compose up --build` ✅ (health 200, login → Hello page, 401 anon, 403 missing permission, 501 stubs; fake ARIA :8090, Mailpit :8025)

Note: this Mac's Docker had no free default address pools, so compose pins its network to `10.213.7.0/24` (`COMPOSE_SUBNET`).
