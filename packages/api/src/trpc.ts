import { db } from "@hjb/db";
import { initTRPC } from "@trpc/server";
import superjson from "superjson";

/** Per-request context. Add auth/session here if you need it. */
export async function createContext(opts: { req: Request }) {
  return { db, req: opts.req };
}
export type Context = Awaited<ReturnType<typeof createContext>>;

const t = initTRPC.context<Context>().create({ transformer: superjson });

export const router = t.router;
export const publicProcedure = t.procedure;
export const createCallerFactory = t.createCallerFactory;
