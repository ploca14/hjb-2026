// App-state tables (users' notes, chat history, settings...). Clinical data lives in IRIS FHIR when IRIS is used.
// After changing this file run `pnpm db:push` (no migrations during the hackathon).
import { sql } from "drizzle-orm";
import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

const id = () =>
  text("id")
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID());

const createdAt = () =>
  integer("created_at", { mode: "timestamp_ms" }).notNull().default(sql`(unixepoch() * 1000)`);

/** Example table. Copy the pattern, then delete it once you have real ones. */
export const notes = sqliteTable("notes", {
  id: id(),
  title: text("title").notNull(),
  body: text("body").notNull().default(""),
  createdAt: createdAt(),
});

export type Note = typeof notes.$inferSelect;
export type NewNote = typeof notes.$inferInsert;
