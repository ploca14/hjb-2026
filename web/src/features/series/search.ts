import { z } from 'zod'
import type { SeriesFilter } from './queries'

/**
 * Filter state of Přehled / Kanban / Klasická tabulka lives in the URL (?f=&m=&q=&p=), so it survives the
 * view switch and can be shared. The router parses "?q=545120" as a number, hence the string coercion.
 */
export const seriesSearchSchema = z.object({
  f: z.string().optional().catch(undefined),
  m: z.coerce.number().int().positive().optional().catch(undefined),
  q: z.union([z.string(), z.number()]).transform(String).optional().catch(undefined),
  p: z.coerce.number().int().positive().optional().catch(undefined),
})

export type SeriesSearch = z.infer<typeof seriesSearchSchema> & { f?: SeriesFilter }
