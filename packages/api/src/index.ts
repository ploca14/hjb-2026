import { irisRouter } from "./routers/iris";
import { notesRouter } from "./routers/notes";
import { createCallerFactory, router } from "./trpc";

export const appRouter = router({
  notes: notesRouter,
  iris: irisRouter,
});

export type AppRouter = typeof appRouter;
export const createCaller = createCallerFactory(appRouter);
export { handleChat } from "./chat";
export { createContext } from "./trpc";
