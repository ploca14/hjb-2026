import { useMemo, useState } from 'react'
import { useNavigate, useSearch } from '@tanstack/react-router'
import { api, type Schemas } from '../../app/api'
import type { DataTableColumn, TableSort } from '../../components/table/DataTable'
import { toast } from '../../components/ui/toast'
import { errorText } from '../../ui/errors'
import { useSeriesList } from '../series/queries'
import { useSeriesFilters } from '../series/useSeriesFilters'

/** The API's maximum page. The department has far fewer active series, so the table holds all of them. */
const ALL_ROWS = 500

/**
 * Every series matching the URL filters (f, m, q) in one request, sorted on the client. The API sorts only by
 * start, contouring and last name, and sorting one page of 50 by „Lékař“ would mislead, so the table loads them all
 * and any header sorts, as in Access. Same query key everywhere, so the header and the table share one request.
 */
export function useSeriesTableQuery() {
  const { filter, machineId, search } = useSeriesFilters()
  return useSeriesList({ filter, machineId, search, pageSize: ALL_ROWS, sort: 'StartDate' })
}

type ApiSort = NonNullable<Schemas['SeriesSort']>

/** The table sorts that the API can do too, kept in the URL (?s=) so the CSV export and a shared link match. */
function toApiSort(sort: TableSort): ApiSort | undefined {
  if (!sort) return 'StartDate'
  if (sort.column === 'lastName' && sort.direction === 'asc') return 'LastName'
  if (sort.column === 'contouringDate' && sort.direction === 'asc') return 'ContouringDate'
  if (sort.column === 'startDate') return sort.direction === 'desc' ? 'StartDateDesc' : undefined
  return undefined
}

function fromApiSort(sort: ApiSort | undefined): TableSort {
  switch (sort) {
    case 'LastName':
      return { column: 'lastName', direction: 'asc' }
    case 'ContouringDate':
      return { column: 'contouringDate', direction: 'asc' }
    case 'StartDateDesc':
      return { column: 'startDate', direction: 'desc' }
    default:
      return { column: 'startDate', direction: 'asc' }
  }
}

const useUrlSort = () => useSearch({ strict: false, select: (s) => (s as { s?: ApiSort }).s })

/** „Export CSV“ for the page header: the table's filters and (where the API can) its sort, downloaded as a file. */
export function useSeriesCsvExport() {
  const { filter, machineId, search } = useSeriesFilters()
  const sort = useUrlSort()
  const [pending, setPending] = useState(false)
  const run = async () => {
    setPending(true)
    try {
      const { data: blob, response } = await api.GET('/api/series/export.csv', {
        params: { query: { filter, machineId, search: search || undefined, sort: sort ?? 'StartDate' } },
        parseAs: 'blob',
      })
      if (!response.ok || !blob) throw new Error(response.status === 501 ? 'Export na serveru zatím není hotový (501).' : `Export selhal (${response.status}).`)
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `serie-${new Date().toISOString().slice(0, 10)}.csv`
      a.click()
      URL.revokeObjectURL(url)
    } catch (e) {
      toast({ tone: 'warn', title: 'Export se nepovedl', description: errorText(e) })
    } finally {
      setPending(false)
    }
  }
  return { run, pending }
}

/**
 * Header sort, sorted on the client. A new sort goes back to page 1. Sorts the API knows go to ?s= too; others (e.g. „Lékař“) stay local and leave
 * ?s= empty, so a reload falls back to Zahájení.
 */
export function useTableSort() {
  const navigate = useNavigate()
  const urlSort = useUrlSort()
  const [sort, setSort] = useState<TableSort>(() => fromApiSort(urlSort))
  const [seen, setSeen] = useState(urlSort)
  if (urlSort !== seen) {
    setSeen(urlSort)
    if (toApiSort(sort) !== urlSort) setSort(fromApiSort(urlSort))
  }
  const change = (next: TableSort) => {
    setSort(next)
    const s = toApiSort(next)
    void navigate({
      to: '.',
      search: (prev: Record<string, unknown>) => ({ ...prev, s: s === 'StartDate' ? undefined : s, p: undefined }) as never,
      replace: true,
    })
  }
  return [sort, change] as const
}

export const PAGE_SIZE = 50

type SortValue = string | number | boolean | null | undefined

const collator = new Intl.Collator('cs', { numeric: true, sensitivity: 'base' })
const isEmpty = (v: SortValue) => v === null || v === undefined || v === ''

function compare(a: SortValue, b: SortValue) {
  if (isEmpty(a) || isEmpty(b)) return isEmpty(a) === isEmpty(b) ? 0 : isEmpty(a) ? 1 : -1
  if (typeof a === 'number' && typeof b === 'number') return a - b
  if (typeof a === 'boolean' && typeof b === 'boolean') return Number(a) - Number(b)
  return collator.compare(String(a), String(b))
}

/**
 * One page of the table: every matching row sorted on the client (same order DataTable would give, empty values last
 * both ways), then cut to 50. Sorting before the cut keeps „Lékař ↑“ correct across pages. The page lives in ?p=,
 * which every filter change clears.
 */
export function useSeriesPage<Row>(rows: Row[], columns: DataTableColumn<Row>[], sort: TableSort) {
  const { page: urlPage, set } = useSeriesFilters()
  const sorted = useMemo(() => {
    const value = sort && columns.find((c) => c.id === sort.column)?.sortValue
    if (!sort || !value) return rows
    const sign = sort.direction === 'asc' ? 1 : -1
    return [...rows].sort((a, b) => {
      const va = value(a)
      const vb = value(b)
      return isEmpty(va) || isEmpty(vb) ? compare(va, vb) : sign * compare(va, vb)
    })
  }, [rows, columns, sort])
  const pageCount = Math.max(1, Math.ceil(sorted.length / PAGE_SIZE))
  const page = Math.min(urlPage, pageCount)
  const start = (page - 1) * PAGE_SIZE
  return {
    rows: useMemo(() => sorted.slice(start, start + PAGE_SIZE), [sorted, start]),
    page,
    total: sorted.length,
    from: sorted.length ? start + 1 : 0,
    to: Math.min(start + PAGE_SIZE, sorted.length),
    setPage: (p: number) => set({ p: p > 1 ? p : undefined }),
  }
}
