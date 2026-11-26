// SQL over HTTP via the Atelier REST API (enabled by default in IRIS). There is no maintained Node driver
// for IRIS SQL, so this is the TypeScript path. Always pass values as `params` (positional `?`), never
// interpolate them into the query string.
import { env } from "@hjb/env";
import type { z } from "zod";
import { IrisError, irisFetch } from "./http";

type SqlValue = string | number | boolean | null;

interface AtelierResponse<Row> {
  status: { errors: Array<{ error: string; code?: number }>; summary: string };
  result: { content: Row[] };
}

export async function sql<Row = Record<string, unknown>>(
  query: string,
  params: SqlValue[] = [],
  options: { namespace?: string } = {},
): Promise<Row[]> {
  const ns = encodeURIComponent(options.namespace ?? env.IRIS_NAMESPACE);
  const res = await irisFetch<AtelierResponse<Row>>(`/api/atelier/v1/${ns}/action/query`, {
    method: "POST",
    json: { query, parameters: params },
  });
  if (res.status.errors.length > 0) {
    throw new IrisError(
      `IRIS SQL error: ${res.status.errors.map((e) => e.error).join("; ")}\n${query}`,
      undefined,
      res,
    );
  }
  return res.result?.content ?? [];
}

/** Like `sql`, but validates every row with a Zod schema so callers get real types. */
export async function sqlTyped<S extends z.ZodType>(
  schema: S,
  query: string,
  params: SqlValue[] = [],
  options: { namespace?: string } = {},
): Promise<z.infer<S>[]> {
  const rows = await sql(query, params, options);
  return rows.map((row) => schema.parse(row));
}
