import { appRouter, createContext } from "@hjb/api";
import { createFileRoute } from "@tanstack/react-router";
import { fetchRequestHandler } from "@trpc/server/adapters/fetch";

function handler({ request }: { request: Request }) {
  return fetchRequestHandler({
    req: request,
    router: appRouter,
    endpoint: "/api/trpc",
    createContext: ({ req }) => createContext({ req }),
    onError: ({ path, error }) => console.error(`tRPC ${path}:`, error),
  });
}

export const Route = createFileRoute("/api/trpc/$")({
  server: { handlers: { GET: handler, POST: handler } },
});
