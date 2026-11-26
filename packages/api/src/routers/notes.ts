// Example router on SQLite (Drizzle). Copy this file for new features, then delete it.
import { desc, eq, schema } from "@hjb/db";
import { z } from "zod";
import { publicProcedure, router } from "../trpc";

export const notesRouter = router({
  list: publicProcedure.query(({ ctx }) =>
    ctx.db.select().from(schema.notes).orderBy(desc(schema.notes.createdAt)),
  ),

  create: publicProcedure
    .input(z.object({ title: z.string().min(1), body: z.string().default("") }))
    .mutation(async ({ ctx, input }) => {
      const [note] = await ctx.db.insert(schema.notes).values(input).returning();
      return note!;
    }),

  delete: publicProcedure
    .input(z.object({ id: z.string() }))
    .mutation(({ ctx, input }) => ctx.db.delete(schema.notes).where(eq(schema.notes.id, input.id))),
});
