import { useNavigate, useSearch } from '@tanstack/react-router'
import { startTransition, useCallback } from 'react'
import type { QuickFilter } from '../classic/columnFilters'
import type { SeriesFilter } from './queries'
import type { SeriesSearch } from './search'

export const FILTERS: { value: SeriesFilter; label: string }[] = [
  { value: 'All', label: 'Vše' },
  { value: 'Mine', label: 'Moje' },
  { value: 'StartingWithin3Days', label: 'Méně než 3 dny' },
  { value: 'ReadyForPlanning', label: 'K plánování' },
  { value: 'IncompleteRecords', label: 'Neúplné záznamy' },
  { value: 'ContouringOverdue', label: 'Po termínu' },
  { value: 'Archived', label: 'Archiv' },
]

/** The chips on Přehled: the rest of FILTERS is reached by a KPI tile (or the URL) and only needs a label. */
export const CHIPS: { value: SeriesFilter; label: string }[] = FILTERS.filter((f) => ['All', 'Mine', 'ReadyForPlanning', 'IncompleteRecords'].includes(f.value))

export type SeriesFilterPatch = Partial<Record<keyof SeriesSearch, string | number | Record<string, string> | undefined>>

/**
 * Writes filter state to the URL. Reads the current search inside the navigation, so it subscribes to nothing; the
 * navigation runs as a transition.
 */
export function useSetSeriesFilters() {
  const navigate = useNavigate()
  return useCallback(
    (patch: SeriesFilterPatch) =>
      startTransition(() => {
        void navigate({
          to: '.',
          search: ((prev: Record<string, unknown>) => {
            const next: Record<string, unknown> = { ...prev }
            if (!('p' in patch)) delete next.p
            for (const [k, v] of Object.entries(patch)) {
              const empty = v === undefined || v === '' || (typeof v === 'object' && Object.keys(v).length === 0)
              if (empty || (k === 'f' && v === 'All')) delete next[k]
              else next[k] = k === 'm' || k === 'p' ? Number(v) : v
            }
            return next
          }) as never,
          replace: true,
        })
      }),
    [navigate],
  )
}

/** The URL keys the filters read; `f` is any string there (search.ts), a SeriesFilter once read. */
type FilterParams = { f?: string; m?: number; q?: string; p?: number; k?: QuickFilter }

const selectFilter = (s: FilterParams) => (s.f ?? 'All') as SeriesFilter

/** Only the active filter chip (?f=), for components that don't care about machine, search or page. */
export function useSeriesFilter(): SeriesFilter {
  return useSearch({ strict: false, select: selectFilter })
}

const selectFilters = (s: FilterParams) => ({ filter: (s.f ?? 'All') as SeriesFilter, machineId: s.m, search: s.q ?? '', page: s.p ?? 1, quick: s.k })

/**
 * Filter state lives in the URL (?f=&m=&q=&p=, see search.ts), so it survives the view switch and can be shared.
 * Selects just these keys (structurally shared), so a view switch (?v=) or another search key doesn't re-render the users.
 */
export function useSeriesFilters() {
  const { filter, machineId, search, page, quick } = useSearch({ strict: false, select: selectFilters, structuralSharing: true })
  const set = useSetSeriesFilters()
  return { filter, machineId, search, page, quick, set }
}
