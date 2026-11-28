import { useQuery } from '@tanstack/react-query'
import { api, unwrap } from '../../app/api'
import { cn } from '../../lib/cn'
import { formatDate, formatDateShort } from '../../ui/format'
import { useLookups, type SeriesDetail, type SeriesListItem } from '../series/queries'

export const menuContent = cn(
  'm-0 min-w-56 rounded-md border border-line bg-surface p-1 text-ink shadow-pop',
  'origin-(--transform-origin) transition-[opacity,scale] duration-150 ease-out',
  'data-starting-style:scale-95 data-starting-style:opacity-0 data-ending-style:scale-95 data-ending-style:opacity-0 data-ending-style:duration-100',
  'motion-reduce:transition-opacity',
)

export const menuItem = cn(
  'flex min-h-8 cursor-pointer items-center gap-2 rounded-sm py-1.5 pr-3 pl-2 text-body text-ink outline-none select-none',
  'data-highlighted:bg-subtle data-disabled:cursor-not-allowed data-disabled:text-muted',
)

const NO_SERIES: SeriesListItem[] = []

/** The patient's series, archived ones too. */
export function usePatientSeries(patientId: number) {
  const { data } = useQuery({
    queryKey: ['series', 'patient', patientId],
    queryFn: () => unwrap(api.GET('/api/patients/{id}', { params: { path: { id: patientId } } })),
    staleTime: 30_000,
  })
  return data?.series ?? NO_SERIES
}

/** Tree node values, shared by the page (which owns the selection) and the tree. */
export const treeValue = {
  series: (id: number) => `series-${id}`,
  course: (id: number) => `course-${id}`,
}

/** The users who can take a step of `role` (its candidates for Řešitel and hand-over). */
export function useCandidates() {
  const { data: lookups } = useLookups()
  return (role: string | null) => lookups?.users.filter((u) => u.roleName === role) ?? []
}

export const DAY = 86_400_000
export const toDay = (iso: string) => Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)))

/** The server's „today“ (the demo clock can differ from the browser), read back from the start date and daysToStart. */
export function seriesToday(s: Pick<SeriesDetail, 'startDate' | 'daysToStart'>): string {
  if (s.startDate && s.daysToStart != null) return new Date(toDay(s.startDate) - s.daysToStart * DAY).toISOString().slice(0, 10)
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** A date of the series' current year without the year („21. 9.“, as in Figma); any other year in full („20. 6. 2016“). */
export const formatDay = (iso: string, today: string) => (iso.startsWith(today.slice(0, 4)) ? formatDateShort(iso) : formatDate(iso))

/** The Řešitel option for „nobody“. */
export const NONE = 'none'

const fetchHistory = (id: number) => unwrap(api.GET('/api/series/{id}/history', { params: { path: { id } } }))
export type HistoryEntry = Awaited<ReturnType<typeof fetchHistory>>[number]

/** The series' change history, shared by the Historie tab and „Poslední změny“. */
export const useSeriesHistory = (id: number) => useQuery({ queryKey: ['history', id], queryFn: () => fetchHistory(id) })
