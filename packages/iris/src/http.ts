import { env } from "@hjb/env";

export class IrisError extends Error {
  constructor(
    message: string,
    readonly status?: number,
    readonly body?: unknown,
  ) {
    super(message);
    this.name = "IrisError";
  }
}

const auth = `Basic ${Buffer.from(`${env.IRIS_USER}:${env.IRIS_PASSWORD}`).toString("base64")}`;

/** fetch against the IRIS web server (port 52773) with Basic auth and JSON handling. */
export async function irisFetch<T>(
  path: string,
  init: RequestInit & { json?: unknown; accept?: string } = {},
): Promise<T> {
  const { json, accept = "application/json", ...rest } = init;
  const headers = new Headers(rest.headers);
  headers.set("Authorization", auth);
  headers.set("Accept", accept);
  if (json !== undefined) headers.set("Content-Type", accept);

  let res: Response;
  try {
    res = await fetch(new URL(path, env.IRIS_URL), {
      ...rest,
      headers,
      body: json !== undefined ? JSON.stringify(json) : rest.body,
      signal: rest.signal ?? AbortSignal.timeout(60_000),
    });
  } catch (cause) {
    throw new IrisError(
      `IRIS is not reachable at ${env.IRIS_URL}. Is it running? (pnpm iris:up)`,
      undefined,
      cause,
    );
  }

  const text = await res.text();
  const body = text ? safeJson(text) : undefined;
  if (!res.ok) {
    throw new IrisError(`IRIS ${init.method ?? "GET"} ${path} -> ${res.status}`, res.status, body);
  }
  return body as T;
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}
