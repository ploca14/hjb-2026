# HJB 2026 · The Fabled 4

Starter pro Hack jak Brno 2026. TanStack Start + tRPC + Drizzle/SQLite + AI SDK + InterSystems IRIS (FHIR, vector search).
Pravidla pro agenty a mapa projektu jsou v [AGENTS.md](AGENTS.md) (`CLAUDE.md` je symlink).

## Rozjetí

```sh
pnpm bootstrap        # .env, volný port, install, SQLite schéma + seed
# do .env doplň ANTHROPIC_API_KEY (a OPENAI_API_KEY pro embeddingy)
pnpm dev              # http://localhost:3000
```

IRIS (volitelné, potřeba Docker, poprvé stahuje ~1,6 GB):

```sh
pnpm iris:up          # IRIS + FHIR server + 6 demo pacientů (Synthea)
pnpm iris:smoke       # ověří FHIR, SQL a vector search z TypeScriptu
```

Bez IRIS aplikace běží dál, jen stránka Patients a nástroje v chatu nejsou k dispozici.

## Struktura

```
apps/web          TanStack Start: routy, UI (shadcn), /api/trpc, /api/chat
packages/api      veškerá logika: tRPC routery, chat s nástroji, práce s FHIR
packages/db       Drizzle schéma + SQLite (stav aplikace)
packages/iris     IRIS přes HTTP: FHIR REST, SQL, vector store
packages/ai       AI SDK: modely, embeddingy, chunking
packages/env      typované .env
infra/iris        Docker image IRIS for Health (z InterSystems kitu)
docs/             spec šablona, specs/, InterSystems reference
```

## Paralelní práce (worktrees)

Každý worktree má vlastní `.env`, `PORT` a `data/app.db`. V novém worktree stačí `pnpm bootstrap`
(zkopíruje klíče z hlavního checkoutu a najde volný port). IRIS je jedna sdílená instance pro všechny.

## Mobilní appka (kdyby)

Veškerá logika je v `packages/api`. Expo appka v `apps/mobile` by volala stejný tRPC router
(`@trpc/client` + `AppRouter` typ) a `/api/chat` (AI SDK `useChat` s `expo/fetch`).
