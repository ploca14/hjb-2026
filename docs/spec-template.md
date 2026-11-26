# <Feature name>

Copy to `docs/specs/<feature>.md`, fill it in, and give the path to the agent.

## Goal
One or two sentences: what the user can do when this is done and why it matters for the demo.

## User flow
1. ...
2. ...

## Data
- Reads: (FHIR resources / SQLite tables / vector store)
- Writes:
- New tables or columns (packages/db/src/schema.ts):

## API (packages/api)
- `router.procedure(input) -> output`

## UI (apps/web)
- Route(s):
- Components:

## Out of scope
- ...

## Done when
- [ ] Works end to end in the browser on the demo data
- [ ] `pnpm typecheck` and `pnpm check` pass
