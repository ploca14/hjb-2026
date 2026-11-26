// End-to-end check of the TypeScript -> IRIS path: FHIR REST, SQL over HTTP, vector search.
// Uses random vectors, so it needs no API key. Run: pnpm iris:smoke
import { displayName, fhir, irisAvailable, sql, vectorStore } from "@hjb/iris";

const ok = (msg: string) => console.log(`✓ ${msg}`);

if (!(await irisAvailable())) {
  console.error("✗ IRIS is not reachable. Run `pnpm iris:up` first.");
  process.exit(1);
}
ok("IRIS reachable");

const { resources, total } = await fhir.search("Patient", { _count: 3 });
ok(`FHIR: ${total} patients, e.g. ${resources.map((p) => displayName(p.name)).join(", ")}`);

const [row] = await sql<{ V: string }>("SELECT $ZVERSION AS V");
ok(`SQL over HTTP: ${row?.V?.slice(0, 60)}`);

const [p] = await sql("SELECT TOP 1 * FROM HSFHIR_X0001_S.Patient");
ok(`FHIR SQL tables readable (HSFHIR_X0001_S.Patient columns: ${Object.keys(p ?? {}).length})`);

const dims = 8;
const store = vectorStore("Smoke.Vectors", dims);
await store.ensure();
await store.clear();
const unit = (i: number) => Array.from({ length: dims }, (_, j) => (j === i ? 1 : 0.01));
await store.upsert({ id: "a", source: "test", text: "alpha" }, unit(0));
await store.upsert({ id: "b", source: "test", text: "beta" }, unit(1));
const hits = await store.search(unit(1), 2);
if (hits[0]?.id !== "b") throw new Error(`Unexpected vector ranking: ${JSON.stringify(hits)}`);
ok(`Vector search: top hit "${hits[0].text}" (score ${hits[0].score.toFixed(3)})`);
await sql("DROP TABLE Smoke.Vectors");

console.log("\nAll good: TypeScript can use IRIS FHIR, SQL and vector search.");
