import { useQuery } from '@tanstack/react-query'
import { api, unwrap } from '../../app/api'

/**
 * The KPIs alone. They ignore the list filter (API), so one cached request serves every filter and the tiles don't
 * flicker while the table refetches. Under ['series'], so step and series changes refresh it.
 */
export function useSeriesKpis(enabled = true) {
  return useQuery({
    queryKey: ['series', 'kpis'],
    queryFn: () => unwrap(api.GET('/api/series', { params: { query: { filter: 'All', page: 1, pageSize: 1 } } })),
    select: (r) => r.kpis,
    enabled,
  })
}
