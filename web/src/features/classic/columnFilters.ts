import { useSearch } from '@tanstack/react-router'
import { useMemo } from 'react'
import { useAppToday } from '../../app/auth'
import type { SeriesListItem } from '../series/queries'
import { SERIES_COLUMNS, type SeriesColumn } from './columns'

/**
 * Client-side filters over the loaded list (the table loads every matching series, up to 500, see useSeriesTableQuery):
 * „Filtr sloupců“ (?sl=, column id → text) and the counts under the KPIs used as a filter (?k=). Both views use them.
 */

export type QuickFilter = 'bez-zakresleni' | 'bez-planujiciho' | 'letos' | 'ceka-na-planujiciho' | 'k-overeni'
export type ColumnFilters = Record<string, string>

/** Lower case without diacritics, so „novakova“ finds „Nováková“ and „RICHTER“ finds „Richter“. */
export const foldText = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('cs')

/** What a column's filter searches: its display text plus its string value (RČ with and without the slash, a date as 28.11.2026 and 2026-11-28). */
export function columnText(c: SeriesColumn, row: SeriesListItem) {
  const text = c.text?.(row)
  const value = c.sortValue?.(row)
  return [text, typeof value === 'string' ? value : null].filter((v): v is string => !!v).join(' ')
}

/** The year a series belongs to: its CT simulation, or its start when it has no CT date. */
const seriesYear = (s: SeriesListItem) => (s.ctSimulationDate ?? s.startDate)?.slice(0, 4) ?? null

export const QUICK_FILTERS: {
  value: QuickFilter
  label: (year: string) => string
  hint: string
  test: (s: SeriesListItem, year: string) => boolean
  /** False: only a KPI tile on Přehled opens it (same test as the API's KPI), no pill under the tiles. */
  pill?: boolean
}[] = [
  {
    value: 'bez-zakresleni',
    label: () => 'Bez data zakreslení',
    hint: 'Série bez data zakreslení: lékař nemá termín konturace. Doplňte ho v detailu série.',
    test: (s) => s.contouringDate == null,
  },
  {
    value: 'bez-planujiciho',
    label: () => 'Bez plánujícího fyzika',
    hint: 'Série, kterým zatím nikdo neplánuje (krok Plánování nemá přiřazeného fyzika).',
    test: (s) => !s.plannerName,
  },
  {
    value: 'letos',
    label: (year) => `V roce ${year}`,
    hint: 'Série s CT simulací (bez ní se zahájením) v letošním roce podle data serveru.',
    test: (s, year) => seriesYear(s) === year,
  },
  // The two KPI tiles that have no API filter (CR-3): the same rule as SeriesQueries.KpisAsync, on the rows the page has.
  {
    value: 'ceka-na-planujiciho',
    label: () => 'Čeká na plánujícího',
    hint: 'Datum zakreslení je zadané, ale plánování nemá přiřazeného fyzika.',
    test: (s) => s.highlights.missingPlanner,
    pill: false,
  },
  {
    value: 'k-overeni',
    label: () => 'K ověření (QA)',
    hint: 'Aspoň jeden kurz čeká na ověření plánu fyzikem.',
    test: (s) => s.steps.some((x) => x.step === 'Verification' && x.status === 'Open'),
    pill: false,
  },
]

type Params = { sl?: ColumnFilters; k?: QuickFilter }
const selectParams = (s: Params) => ({ sl: s.sl, k: s.k })

/** The column filters and the quick filter from the URL. */
export function useListFilters() {
  const { sl, k } = useSearch({ strict: false, select: selectParams, structuralSharing: true })
  const columnFilters = useMemo(() => Object.fromEntries(Object.entries(sl ?? {}).filter(([, v]) => v.trim() !== '')), [sl])
  return { columnFilters, quick: k, active: Object.keys(columnFilters).length > 0 || !!k }
}

/** The server's year (App:Today), not the browser's clock. */
export function useServerYear() {
  return useAppToday().slice(0, 4)
}

export function applyColumnFilters(rows: SeriesListItem[], filters: ColumnFilters) {
  const tests = Object.entries(filters).flatMap(([id, text]) => {
    const column = SERIES_COLUMNS.find((c) => c.id === id)
    const needle = foldText(text.trim())
    return column && needle ? [(s: SeriesListItem) => foldText(columnText(column, s)).includes(needle)] : []
  })
  return tests.length ? rows.filter((s) => tests.every((t) => t(s))) : rows
}

/** The loaded rows after the column filters and the quick filter. */
export function useVisibleSeries(items: SeriesListItem[] | undefined) {
  const { columnFilters, quick } = useListFilters()
  const year = useServerYear()
  return useMemo(() => {
    const rows = applyColumnFilters(items ?? [], columnFilters)
    const q = QUICK_FILTERS.find((f) => f.value === quick)
    return q ? rows.filter((s) => q.test(s, year)) : rows
  }, [items, columnFilters, quick, year])
}

/** How many loaded rows (after the column filters) each quick filter would keep. */
export function useQuickCounts(items: SeriesListItem[] | undefined) {
  const { columnFilters } = useListFilters()
  const year = useServerYear()
  return useMemo(() => {
    if (!items) return undefined
    const rows = applyColumnFilters(items, columnFilters)
    return Object.fromEntries(QUICK_FILTERS.map((f) => [f.value, rows.filter((s) => f.test(s, year)).length])) as Record<QuickFilter, number>
  }, [items, columnFilters, year])
}
