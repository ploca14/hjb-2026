import { tool } from 'ai'
import { z } from 'zod'

/**
 * One request for several series („Nagy a Pham mají hotovou konturaci…“). The agent announces the series first
 * (planBatch), then does them one by one; every save still gets its own approval card. The bar uses the plan for the
 * running tally („1 ze 2“) and to give the turn enough steps for all of them.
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

const seriesOnPage = () => Number(/^\/series\/(\d+)/.exec(window.location.pathname)?.[1]) || null

export const batch = {
  /** A new request starts clean, unless the previous batch is still underway (the agent asked something mid-way). */
  begin() {
    if (items.every((i) => i.outcome)) items = []
  },
  /** Step limit for the turn: room for every series of the batch, still bounded by its cap. */
  stepLimit() {
    return BASE_STEPS + STEPS_PER_SERIES * Math.max(0, items.length - 1)
  },
  /** The series being worked on: the unfinished one on the page, else the next unfinished one, else the one on the page. */
  current(): Item | null {
    if (items.length < 2) return null
    const id = seriesOnPage()
    return items.find((i) => i.seriesId === id && !i.outcome) ?? items.find((i) => !i.outcome) ?? items.find((i) => i.seriesId === id) ?? null
  },
  /** „1 ze 2 · Nagy C1“ for the activity line and the card, or null outside a batch. */
  tally(): string | null {
    const c = batch.current()
    return c ? `${items.indexOf(c) + 1} ze ${items.length} · ${c.label}` : null
  },
  /** The person answered the card for the series on the page. */
  record(outcome: Outcome) {
    const id = seriesOnPage()
    const item = items.find((i) => i.seriesId === id && !i.outcome)
    if (item) item.outcome = outcome
  },
  /** True while other series of the batch still wait, so one refused card doesn't end the whole request. */
  othersPending() {
    const id = seriesOnPage()
    return items.length > 1 && items.some((i) => i.seriesId !== id && !i.outcome)
  },
}

export const planBatch = tool({
  description:
    'Ohlásí dávku: když se požadavek týká dvou a více sérií, zavolej to před první změnou se všemi sériemi, ' +
    'kterých se týká (seriesId z findSeries, label jako „Nagy C1“). Pak je udělej po jedné, každou s vlastním potvrzením.',
  inputSchema: z.object({
    series: z.array(z.object({ seriesId: z.number(), label: z.string().describe('Příjmení a série, např. „Nagy C1“.') })).min(2),
    confirmedByUser: z.boolean().optional().describe(`true, jen když uživatel výslovně odsouhlasil dávku větší než ${BATCH_ASK_ABOVE} sérií.`),
  }),
  execute: async ({ series, confirmedByUser }) => {
    const unique = series.filter((s, i) => series.findIndex((x) => x.seriesId === s.seriesId) === i)
    const list = unique.map((s) => s.label).join(', ')
    if (unique.length > BATCH_MAX)
      return { error: `To je ${unique.length} sérií; najednou jich udělám nejvýš ${BATCH_MAX}. Nic neměň: řekni to uživateli a navrhni užší výběr.` }
    if (unique.length > BATCH_ASK_ABOVE && !confirmedByUser)
      return {
        error: `To je ${unique.length} sérií (víc než ${BATCH_ASK_ABOVE}). Nic neměň: vyjmenuj je uživateli (${list}) a zeptej se, jestli je mám udělat všechny. Po souhlasu zavolej planBatch znovu s confirmedByUser: true.`,
      }
    items = unique.map((s) => ({ seriesId: s.seriesId, label: s.label }))
    return {
      ok: true,
      plan: `Udělám to u ${unique.length} sérií: ${list}.`,
      next: 'Teď je udělej po jedné v tomto pořadí; každá změna má vlastní kartu potvrzení. Na konci shrň, co se uložilo a co ne.',
    }
  },
})
