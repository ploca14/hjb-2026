import { env, fromRoot } from "@hjb/env";
import { defineConfig } from "drizzle-kit";

export default defineConfig({
  dialect: "sqlite",
  schema: "./src/schema.ts",
  out: "./migrations",
  dbCredentials: { url: fromRoot(env.DATABASE_URL) },
});
