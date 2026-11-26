# AGENTS.md

Hackathon project for **Hack jak Brno 2026** (healthcare, 27–29 Nov 2026). Speed matters more than
polish, but the demo must work end to end. Read this whole file before changing code.

## Stack

- **pnpm monorepo**, TypeScript everywhere, end-to-end types. Node ≥ 22.12.
- `apps/web` – TanStack Start (React 19, file-based routing, SSR) + Tailwind v4 + shadcn/ui.
- `packages/api` – **all business logic**: tRPC router, `/api/chat` handler, IRIS/FHIR shaping. Web (and a
  possible Expo app) are thin clients of this package.
- `packages/db` – Drizzle ORM + SQLite (`better-sqlite3`) for app state.
- `packages/iris` – InterSystems IRIS client over HTTP: FHIR R4 REST, SQL, vector search.
- `packages/ai` – Vercel AI SDK v7: model registry, embeddings, chunking.
- `packages/env` – typed env from the repo-root `.env` (Zod). Import `env` from `@hjb/env`, never read
  `process.env` directly.
- `infra/iris` – Docker image for IRIS for Health Community + FHIR server (from InterSystems' kit).

## Commands

```sh
pnpm bootstrap        # first run in a clone/worktree: .env, port, install, db push + seed
pnpm dev              # web app on $PORT (default 3000)
pnpm typecheck        # all packages
pnpm check / fix      # Biome lint + format
pnpm db:push          # apply packages/db/src/schema.ts to SQLite (no migrations)
pnpm db:seed | db:studio
pnpm iris:up          # start IRIS, create FHIR server, load demo patients (idempotent)
pnpm iris:smoke       # verify FHIR + SQL + vector search from TypeScript
pnpm iris:down | iris:reset | iris:logs
```

Before saying you are done: `pnpm typecheck && pnpm check` must pass, and you must have exercised the
feature. Do not leave the dev server running on someone else's port.

**Verify UI changes in the browser.** This is a standing instruction to use your browser/preview tools
(in T3 Code: the built-in preview); nobody reads the code, so this check is the review.

1. Start `pnpm dev` in the background. Your port is `PORT` in this worktree's `.env`
   (run `pnpm bootstrap` first if there is no `.env`).
2. Open `http://localhost:$PORT`. The first request after start can 404 while Vite warms up; reload once.
3. Click through what you changed, plus the home page, so you notice if you broke something else.
4. Check the browser console and the dev server output for errors. Any error, blank page or stuck loader
   means you are not done.
5. Close the tab and stop the dev server you started.

For server-only changes (tRPC, IRIS, AI), calling the endpoint with curl is enough.

## Final report: proof, not code

The team does not read the code. Your final message must **show** that the work is done, using evidence
from steps 2–4 above. The user explicitly asks for screenshots in every report, so taking them is part of the task.

- **Screenshots, embedded inline.** In T3 Code take them with `preview_snapshot` and `save: true`, then embed
  the returned `screenshotPath` as `![what it shows](/absolute/path.png)`. With other browser tools
  (Playwright, Chrome DevTools), save the PNG to a file and embed it the same way. One screenshot per
  changed screen or state, taken after the change, with real data on screen, not an empty state.
- **A recording for flows.** If the change is an interaction (chat answering, a form submitting, a multi-step
  flow), record it with `preview_recording_start` / `preview_recording_stop` and embed or link the file.
- **Server-only changes:** paste the curl command and the relevant part of the response.
- **Checks:** one line each, e.g. `typecheck ✅ · check ✅ · console: no errors`.
- **What is not done or not verified**, stated plainly. Never claim something works that you did not see working.

Keep the prose short: what changed for the user (not which files), then the proof. Do not paste code or diffs
unless asked.

## Where things go

| Task | Place |
|---|---|
| New page | `apps/web/src/routes/<name>.tsx` (file-based; `$id` for params). Route tree regenerates on `pnpm dev`. |
| Server logic / data access | `packages/api/src/<feature>.ts`, exposed via a router in `packages/api/src/routers/`, registered in `packages/api/src/index.ts` |
| New table / column | `packages/db/src/schema.ts`, then `pnpm db:push` |
| AI tool for the chat | `tools` in `packages/api/src/chat.ts` |
| One-off LLM call (summaries, extraction) | `generateText({ model: model(), output: Output.object({ schema }) })` in `packages/api` |
| UI primitives | `pnpm dlx shadcn@latest add <component>` inside `apps/web` (imports use `@/`) |

Never put business logic in route components or in `apps/web` server routes. Server routes only adapt
HTTP to `@hjb/api`.

## Patterns

**tRPC procedure** (see `packages/api/src/routers/notes.ts`):

```ts
export const thingsRouter = router({
  list: publicProcedure.query(({ ctx }) => ctx.db.select().from(schema.things)),
  create: publicProcedure.input(z.object({ name: z.string() })).mutation(({ ctx, input }) => ...),
});
```

**Using it in React** (TanStack Query + tRPC options proxy):

```tsx
const trpc = useTRPC();
const things = useQuery(trpc.things.list.queryOptions());
const create = useMutation(trpc.things.create.mutationOptions({
  onSuccess: () => queryClient.invalidateQueries({ queryKey: trpc.things.list.queryKey() }),
}));
```

Prefetch in a route `loader` with `context.queryClient.ensureQueryData(context.trpc.x.queryOptions())`.

**AI SDK v7** (not v4/v5: APIs changed). Check `node_modules/ai/docs/` when unsure.
- Streaming chat: `streamText(...)` → `createUIMessageStreamResponse({ stream: toUIMessageStream({ stream: result.stream }) })`.
- Multi-step tools: `stopWhen: isStepCount(n)`; tools: `tool({ description, inputSchema: z.object(...), execute })`.
- Structured output: `generateText({ model: model(), output: Output.object({ schema }), prompt })` → `result.output`.
- Models: `model()` uses `AI_MODEL`; pass `"anthropic:claude-haiku-5-5"` for cheap/fast steps.
- Client: `useChat()` from `@ai-sdk/react`; tool calls appear as `part.type === "tool-<name>"`.

## InterSystems IRIS

IRIS is optional at runtime: the app must still load when it is down (`irisAvailable()`, `iris.status`).
When it is up, it is the **source of truth for clinical data**; SQLite is only for app state.

- FHIR: `fhir.search("Patient", { name: "x", _count: 20 })`, `fhir.read("Observation", id)`,
  `fhir.everything(patientId)`, `fhir.create({ resourceType: "Observation", ... })`. Types are `fhir4.*`.
- SQL: `sql<Row>("SELECT ... WHERE x = ?", [value])`. Always bind values with `?`; never interpolate.
  FHIR data is also queryable as SQL tables in schema `HSFHIR_X0001_S` (e.g. `HSFHIR_X0001_S.Patient`).
  Quirk: the HTTP SQL API returns JSON-looking strings already parsed into objects; numbers may come back
  as strings. Validate rows with `sqlTyped(zodSchema, ...)`.
- Vector search: `vectorStore("App.Something", EMBEDDING_DIMENSIONS)` → `ensure()`, `upsert(doc, embedding)`,
  `search(embedding, k)`. Embeddings from `embedText` / `embedTexts` (`@hjb/ai`, needs `OPENAI_API_KEY`).
  Ready-made RAG helpers: `indexDocument` / `searchKnowledge` in `packages/api/src/knowledge.ts`.
- Concepts and SQL syntax: `docs/intersystems/*.md` (Python examples, translate to the helpers above).
- Portal: http://localhost:52773/csp/sys/UtilHome.csp (`SuperUser` / `SYS`). One IRIS instance is shared
  by every worktree on the machine, so prefix tables you create with your feature name and do not wipe
  shared data.

For the InterSystems prize, use IRIS visibly and meaningfully (FHIR as the data model, vector search,
FHIR SQL, IntegratedML), not just as a key-value store.

## Conventions

- TypeScript strict, no `any`. Zod at every boundary (tRPC inputs, LLM outputs, external APIs).
- Small files, named exports, no barrel re-exports beyond each package's `src/index.ts`.
- UI text in Czech unless the spec says otherwise; code, comments and identifiers in English.
- Secrets only in `.env` (gitignored). Each worktree has its own `.env`, `PORT` and `data/app.db`.
- Don't add dependencies when an existing one does the job. Ask before adding a new framework.
- Commit small and often with clear messages; don't commit `.env` or `data/*.db`.

## Specs

Larger features start as a spec: copy `docs/spec-template.md` to `docs/specs/<feature>.md`, fill it in,
then implement exactly that. If the spec is unclear, ask instead of guessing.
