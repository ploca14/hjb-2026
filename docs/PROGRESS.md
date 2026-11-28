# Progress log

## Phase 0 – skeleton and contracts (orchestrator) – in progress

- Solution, monolith, fake ARIA, tests, web (Vite + React + TanStack Query + React Router + Tailwind + openapi-fetch).
- Entities, `AppDbContext`, first migration `Initial`, seed (step definitions, 3 roles, 3 demo users).
- Cookie login + permission policies work; all other endpoints are typed 501 stubs → `web/openapi.json` → `web/src/api/schema.d.ts`.
- Docs: ARCHITECTURE, CONTRACTS, LANES, AGENTS (CLAUDE.md → symlink).

| Lane | Status |
| --- | --- |
| A – Data | not started |
| B – API | not started |
| C – Frontend | not started |
| D – Integrations | not started |

**Last verified:** `dotnet build` ✅ · `dotnet test` ✅ (3) · `npm run build` ✅ · `npm run lint` ✅ · compose: pending
