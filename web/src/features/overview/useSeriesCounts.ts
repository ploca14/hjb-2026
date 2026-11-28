import { keepPreviousData, useQueries } from '@tanstack/react-query'
import { api, unwrap } from '../../app/api'
import type { SeriesFilter } from '../series/queries'

/** How many series match, from a pageSize=1 request (the API has no per-filter totals). Under 'series', so any series change refreshes it. */
export const countQuery = (filter: SeriesFilter, machineId: number | undefined, search: string, enabled = true) => ({
  queryKey: ['series', 'count', { filter, machineId, search }],
  queryFn: async () =>
    (
      await unwrap(
        api.GET('/api/series', {
          params: { query: { filter, machineId, search: search || undefined, page: 1, pageSize: 1 } },
        }),
      )
    ).total,
  enabled,
  staleTime: 30_000,
  placeholderData: keepPreviousData,
})

/** Unfiltered number of active series (no filter, machine or search), for the page subtitle. Shares the toolbar's cache. */
export function useActiveSeriesTotal() {
  return useQueries({ queries: [countQuery('All', undefined, '')], combine: ([r]) => r.data })
}
