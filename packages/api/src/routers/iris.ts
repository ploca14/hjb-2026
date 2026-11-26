import { irisAvailable } from "@hjb/iris";
import { z } from "zod";
import { indexDocument, searchKnowledge } from "../knowledge";
import { listPatients, patientSummary } from "../patients";
import { publicProcedure, router } from "../trpc";

export const irisRouter = router({
  status: publicProcedure.query(async () => ({ available: await irisAvailable() })),

  patients: publicProcedure
    .input(z.object({ name: z.string().optional(), limit: z.number().max(200).optional() }))
    .query(({ input }) => listPatients(input)),

  patient: publicProcedure
    .input(z.object({ id: z.string() }))
    .query(({ input }) => patientSummary(input.id)),

  indexDocument: publicProcedure
    .input(z.object({ id: z.string(), source: z.string(), text: z.string().min(1) }))
    .mutation(({ input }) => indexDocument(input)),

  search: publicProcedure
    .input(z.object({ query: z.string().min(1), k: z.number().max(20).default(5) }))
    .query(({ input }) => searchKnowledge(input.query, input.k)),
});
