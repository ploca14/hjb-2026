import { z } from 'zod'
import type { SeriesFilter } from './queries'

/**
 * Filter state of Přehled / Kanban / Klasická tabulka lives in the URL (?f=&m=&q=&p=&sl=&k=), so it survives the
 * view switch and can be shared. The router parses "?q=545120" as a number, hence the string coercion.
 */
export const seriesSearchSchema = z.object({
  f: z.string().optional().catch(undefined),
  m: z.coerce.number().int().positive().optional().catch(undefined),
  q: z.union([z.string(), z.number()]).transform(String).optional().catch(undefined),
  p: z.coerce.number().int().positive().optional().catch(undefined),
  /** Column filters of the table („Filtr sloupců“): column id → text the column must contain. */
  sl: z.record(z.string(), z.union([z.string(), z.number()]).transform(String)).optional().catch(undefined),
  /** A count under the KPIs used as a filter (see quickFilters.ts). */
  k: z.enum(['bez-zakresleni', 'bez-planujiciho', 'letos', 'ceka-na-planujiciho', 'k-overeni']).optional().catch(undefined),
})

export type SeriesSearch = z.infer<typeof seriesSearchSchema> & { f?: SeriesFilter }
