import { db, schema } from "./index";

await db.delete(schema.notes);
await db.insert(schema.notes).values([
  { title: "Hello from the seed", body: "Edit packages/db/src/seed.ts" },
  { title: "Second note", body: "Run `pnpm db:seed` again to reset." },
]);
console.log("Seeded.");
