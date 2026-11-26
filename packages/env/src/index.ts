// Typed, validated environment shared by every package. Server-only: never import from client code.
import { existsSync } from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { config } from "dotenv";
import { z } from "zod";

/** Walks up from cwd to the directory holding pnpm-workspace.yaml (the repo or worktree root). */
function findRepoRoot(from = process.cwd()): string {
  let dir = resolve(from);
  while (true) {
    if (existsSync(join(dir, "pnpm-workspace.yaml"))) return dir;
    const parent = dirname(dir);
    if (parent === dir) return process.cwd();
    dir = parent;
  }
}

export const repoRoot = findRepoRoot();
config({ path: join(repoRoot, ".env"), quiet: true });

const schema = z.object({
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  PORT: z.coerce.number().int().default(3000),
  DATABASE_URL: z.string().default("data/app.db"),

  ANTHROPIC_API_KEY: z.string().optional(),
  OPENAI_API_KEY: z.string().optional(),
  AI_MODEL: z.string().default("anthropic:claude-sonnet-5-5"),
  EMBEDDING_MODEL: z.string().default("openai:text-embedding-3-small"),

  IRIS_URL: z.url().default("http://localhost:52773"),
  IRIS_USER: z.string().default("SuperUser"),
  IRIS_PASSWORD: z.string().default("SYS"),
  IRIS_NAMESPACE: z.string().default("FHIRSERVER"),
  IRIS_FHIR_PATH: z.string().default("/fhir/r4"),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  throw new Error(`Invalid environment (.env):\n${z.prettifyError(parsed.error)}`);
}

export const env = parsed.data;

/** Resolves a path from .env relative to the repo root, so every worktree uses its own files. */
export function fromRoot(path: string): string {
  return isAbsolute(path) ? path : join(repoRoot, path);
}
