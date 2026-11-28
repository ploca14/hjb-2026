import { useNavigate, useSearch } from '@tanstack/react-router'
import type { SeriesFilter } from './queries'
import type { SeriesSearch } from './search'

export const FILTERS: { value: SeriesFilter; label: string }[] = [
  { value: 'All', label: 'Vše' },
  { value: 'Mine', label: 'Moje' },
  { value: 'StartingWithin3Days', label: 'Méně než 3 dny' },
  { value: 'ReadyForPlanning', label: 'K plánování' },
  { value: 'IncompleteRecords', label: 'Neúplné záznamy' },
  { value: 'ContouringOverdue', label: 'Nezakresleno včas' },
  { value: 'Archived', label: 'Archiv' },
]

/** Filter state lives in the URL (?f=&m=&q=&p=, see search.ts), so it survives the view switch and can be shared. */
export function useSeriesFilters() {
  const params = useSearch({ strict: false }) as SeriesSearch
  const navigate = useNavigate()
  const filter: SeriesFilter = params.f ?? 'All'
  const machineId = params.m
  const search = params.q ?? ''
  const page = params.p ?? 1
  const set = (patch: Partial<Record<keyof SeriesSearch, string | number | undefined>>) => {
    const next: Record<string, unknown> = { ...params }
    if (!('p' in patch)) delete next.p
    for (const [k, v] of Object.entries(patch)) {
      if (v === undefined || v === '' || (k === 'f' && v === 'All')) delete next[k]
      else next[k] = k === 'm' || k === 'p' ? Number(v) : v
    }
    void navigate({ to: '.', search: next as never, replace: true })
  }
  return { filter, machineId, search, page, set }
}
