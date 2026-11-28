# Progress log

## Phase 0 – skeleton and contracts (orchestrator) – done

- Solution, monolith, fake ARIA, tests, web (Vite + React + TanStack Query + React Router + Tailwind + openapi-fetch).
- Entities, `AppDbContext`, first migration `Initial`, seed (step definitions, 3 roles, 3 demo users).
- Cookie login + permission policies work; all other endpoints are typed 501 stubs → `web/openapi.json` → `web/src/api/schema.d.ts`.
- Docs: ARCHITECTURE, CONTRACTS, LANES, AGENTS (CLAUDE.md → symlink).

| Lane | Status |
| --- | --- |
| A – Data | merged (`5eb973c`): 116 series / 96 courses, 5 data issues |
| B – API | merged (`afb81fc`): all auth + feature endpoints |
| C – Frontend | Phase 1 running (branch `lane/c-frontend`, MSW mocks) |
| D – Integrations | Phase 1 running (branch `lane/d-integrations`) |

**Last verified (A+B merged):** `dotnet build` ✅ · `dotnet test` ✅ (58) · `npm run build` ✅ · `npm run lint` ✅

Note: this Mac's Docker had no free default address pools, so compose pins its network to `10.213.7.0/24` (`COMPOSE_SUBNET`).
