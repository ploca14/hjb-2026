import { tool } from 'ai'
import { z } from 'zod'

/**
 * One request for several series („Nagy a Pham mají hotovou konturaci…“). The agent announces the series first
 * (planBatch), then does them one by one; every save still gets its own approval card. The bar uses the plan for the
 * running tally („1 ze 2“) and to give the turn enough steps for all of them.
 *
 * The set comes from findSeries, not from the model's text: findSeries records every series it returned (and for which
 * filter or search), planBatch accepts only those ids (and, with a filter, only that filter's result), takes the labels
 * from the API data, and while the batch runs a save on a series outside it is held back (batchGuard).
 */

/** Done without asking; a bigger batch needs the person's yes first. */
export const BATCH_ASK_ABOVE = 5
/** Never more than this in one go. */
export const BATCH_MAX = 10
/** Model steps for a single-series request, and for each further series of a batch. */
export const BASE_STEPS = 16
const STEPS_PER_SERIES = 14

type Outcome = 'approved' | 'refused'
type Item = { seriesId: number; label: string; outcome?: Outcome }

let items: Item[] = []
/** What the batch was taken from, for the card: a findSeries filter, or null for series found by name. */
let scopeFilter: string | null = null

export const SERIES_FILTERS = ['All', 'StartingWithin3Days', 'ReadyForPlanning', 'IncompleteRecords', 'ContouringOverdue'] as const
const FILTER_CS: Record<string, string> = {
  All: 'Všechny série',
  StartingWithin3Days: 'Zahájení do 3 dnů',
  ReadyForPlanning: 'Čeká na plánování',
  IncompleteRecords: 'Neúplné záznamy',
  ContouringOverdue: 'Konturace po termínu',
}

/** Every series findSeries returned in this session: its label from the API, and the filters whose result held it. */
const found = new Map<number, { label: string; filters: Set<string> }>()

const seriesOnPage = () => Number(/^\/series\/(\d+)/.exec(window.location.pathname)?.[1]) || null
/** The series the agent last reached from a list („Hotovo Malá C1“ on Moje konturace), where the URL names none. */
let touched: number | null = null
/** The series being worked on: the one on the page, else the one the agent last picked from a list. */
const activeSeries = () => seriesOnPage() ?? touched

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
/**
 * The one unfinished series of the list whose label („Malá C1“) the control's name holds as whole words, so „Polák C1“
 * doesn't match „Hotovo Polák C11“. Null when none does, or when several do (two „Nováková C1“): better no guess.
 */
export function seriesNamed(name: string, list: readonly { seriesId: number; label: string; outcome?: unknown }[]): number | null {
  const norm = (s: string) => s.replace(/\s+/g, ' ').trim().toLocaleLowerCase('cs')
  const text = norm(name)
  const hits = list.filter((i) => !i.outcome && new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(norm(i.label))}(?![\\p{L}\\p{N}])`, 'u').test(text))
  return hits.length === 1 ? hits[0].seriesId : null
}

export const batch = {
  /** findSeries returned these series (for this filter; no filter = All). Only they can go into a batch. */
  found(filter: string | undefined, series: { seriesId: number; label: string }[]) {
    for (const s of series) {
      const f = found.get(s.seriesId) ?? { label: s.label, filters: new Set<string>() }
      f.label = s.label
      f.filters.add(filter ?? 'All')
      found.set(s.seriesId, f)
    }
  },
  /** False while a batch is underway and this series isn't in it (a save there is held back). */
  allows(seriesId: number) {
    return items.length < 2 || items.every((i) => i.outcome) || items.some((i) => i.seriesId === seriesId)
  },
  /** The whole set for the approval card: „Dávka (Zahájení do 3 dnů): Nagy C1, Pham C1“, or null outside a batch. */
  scope(): string | null {
    if (items.length < 2) return null
    return `Dávka${scopeFilter ? ` (${FILTER_CS[scopeFilter] ?? scopeFilter})` : ''}: ${items.map((i) => i.label).join(', ')}`
  },
  /** A new request starts clean, unless the previous batch is still underway (the agent asked something mid-way). */
  begin() {
    if (items.every((i) => i.outcome)) {
      items = []
      touched = null
    }
  },
  /** The agent is about to use a control: when its name names one unfinished series of the batch, that one is now being worked on. */
  touch(name: string) {
    if (items.length < 2) return
    const id = seriesNamed(name, items)
    if (id) touched = id
  },
  /** Step limit for the turn: room for every series of the batch, still bounded by its cap. */
  stepLimit() {
    return BASE_STEPS + STEPS_PER_SERIES * Math.max(0, items.length - 1)
  },
  /** The series being worked on: the unfinished one on the page, else the next unfinished one, else the one on the page. */
  current(): Item | null {
    if (items.length < 2) return null
    const id = activeSeries()
    return items.find((i) => i.seriesId === id && !i.outcome) ?? items.find((i) => !i.outcome) ?? items.find((i) => i.seriesId === id) ?? null
  },
  /** „1 ze 2 · Nagy C1“ for the activity line and the card, or null outside a batch. */
  tally(): string | null {
    const c = batch.current()
    return c ? `${items.indexOf(c) + 1} ze ${items.length} · ${c.label}` : null
  },
  /** The person answered the card for the series being worked on. */
  record(outcome: Outcome) {
    const id = activeSeries()
    const item = items.find((i) => i.seriesId === id && !i.outcome)
    if (item) item.outcome = outcome
  },
  /** True while other series of the batch still wait, so one refused card doesn't end the whole request. */
  othersPending() {
    const id = activeSeries()
    return items.length > 1 && items.some((i) => i.seriesId !== id && !i.outcome)
  },
}

export const planBatch = tool({
  description:
    'Ohlásí dávku: když se požadavek týká dvou a více sérií, zavolej to před první změnou se všemi sériemi, ' +
    'kterých se týká. Dát do ní jde jen seriesId, které vrátil findSeries; když výběr vychází z filtru findSeries ' +
    '(např. StartingWithin3Days), uveď ho ve filter a dej jen série z jeho výsledku. Pak je udělej po jedné, každou s vlastním potvrzením.',
  inputSchema: z.object({
    series: z.array(z.object({ seriesId: z.number().describe('seriesId z výsledku findSeries.') })).min(2),
    filter: z.enum(SERIES_FILTERS).optional().describe('Filtr findSeries, ze kterého dávka vychází. Bez něj série nalezené podle jména.'),
    confirmedByUser: z.boolean().optional().describe(`true, jen když uživatel výslovně odsouhlasil dávku větší než ${BATCH_ASK_ABOVE} sérií.`),
  }),
  execute: async ({ series, filter, confirmedByUser }) => {
    const ids = [...new Set(series.map((s) => s.seriesId))]
    const unknown = ids.filter((id) => !found.has(id))
    if (unknown.length)
      return { error: `Série ${unknown.join(', ')} findSeries nevrátil. Nic neměň: najdi série přes findSeries a do dávky dej jen seriesId z jeho výsledku.` }
    const outside = filter ? ids.filter((id) => !found.get(id)!.filters.has(filter)) : []
    if (outside.length)
      return {
        error: `${outside.map((id) => found.get(id)!.label).join(', ')} není ve výsledku findSeries s filtrem ${filter}. Nic neměň: do dávky dej jen série, které ten filtr vrátil.`,
      }
    const unique = ids.map((seriesId) => ({ seriesId, label: found.get(seriesId)!.label }))
    const list = unique.map((s) => s.label).join(', ')
    if (unique.length > BATCH_MAX)
      return { error: `To je ${unique.length} sérií; najednou jich udělám nejvýš ${BATCH_MAX}. Nic neměň: řekni to uživateli a navrhni užší výběr.` }
    if (unique.length > BATCH_ASK_ABOVE && !confirmedByUser)
      return {
        error: `To je ${unique.length} sérií (víc než ${BATCH_ASK_ABOVE}). Nic neměň: vyjmenuj je uživateli (${list}) a zeptej se, jestli je mám udělat všechny. Po souhlasu zavolej planBatch znovu s confirmedByUser: true.`,
      }
    items = unique.map((s) => ({ seriesId: s.seriesId, label: s.label }))
    touched = null
    scopeFilter = filter && filter !== 'All' ? filter : null
    return {
      ok: true,
      plan: `Udělám to u ${unique.length} sérií: ${list}.`,
      series: unique,
      next: 'Teď je udělej po jedné v tomto pořadí, jiné série neměň; každá změna má vlastní kartu potvrzení. Na konci shrň, co se uložilo a co ne.',
    }
  },
})
