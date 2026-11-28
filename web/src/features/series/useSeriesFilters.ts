import { useSearchParams } from 'react-router'
import type { SeriesFilter } from './queries'

export const FILTERS: { value: SeriesFilter; label: string }[] = [
  { value: 'All', label: 'Vše' },
  { value: 'Mine', label: 'Moje' },
  { value: 'StartingWithin3Days', label: 'Méně než 3 dny' },
  { value: 'ReadyForPlanning', label: 'K plánování' },
  { value: 'IncompleteRecords', label: 'Neúplné záznamy' },
  { value: 'ContouringOverdue', label: 'Nezakresleno včas' },
  { value: 'Archived', label: 'Archiv' },
]

/** Filter state lives in the URL (?f=&m=&q=&p=), so it survives the view switch and can be shared. */
export function useSeriesFilters() {
  const [params, setParams] = useSearchParams()
  const filter = (params.get('f') as SeriesFilter | null) ?? 'All'
  const machineId = Number(params.get('m')) || undefined
  const search = params.get('q') ?? ''
  const page = Number(params.get('p')) || 1
  const set = (patch: Record<string, string | number | undefined>) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        if (!('p' in patch)) next.delete('p')
        for (const [k, v] of Object.entries(patch)) {
          if (v === undefined || v === '' || (k === 'f' && v === 'All')) next.delete(k)
          else next.set(k, String(v))
        }
        return next
      },
      { replace: true },
    )
  return { filter, machineId, search, page, set }
}
