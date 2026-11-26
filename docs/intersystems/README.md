# InterSystems reference

Copied from the official [FHIR-AI-Hackathon-Kit](https://github.com/intersystems-community/FHIR-AI-Hackathon-Kit) (branch V2), `skills/`.
They are written for **Python**. Use them for IRIS concepts and SQL syntax (VECTOR columns, VECTOR_COSINE,
FHIR SQL Builder, IntegratedML), but implement in TypeScript through `@hjb/iris`:

| Python in these docs | Our TypeScript |
|---|---|
| `iris.connect(...)` + `cursor.execute(sql, params)` | `sql(query, params)` from `@hjb/iris` |
| `requests` against `/fhir/r4` | `fhir.read / search / create / everything` from `@hjb/iris` |
| `openai.embeddings.create` | `embedText / embedTexts` from `@hjb/ai` |
| vector table + search function | `vectorStore(table, dims)` from `@hjb/iris` |

The Python kit is the fallback if something truly needs the native driver: clone the kit and run its
scripts against the same `hjb-iris` container (ports 1972 / 52773, `SuperUser` / `SYS`).
