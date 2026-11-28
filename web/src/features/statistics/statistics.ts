import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useMemo } from 'react'
import { $api, api, unwrap, type Schemas } from '../../app/api'
import { useAppToday } from '../../app/auth'
import { courseStatistics, planStatistics, type By, type MatrixRow, type People, type Period, type Scope } from './access'

export type StatRow = Schemas['StatisticsRowDto']
export type GroupBy = Schemas['StatisticsGroupBy']

/** The `?podle=` value in the URL, the API grouping and the labels of one dimension. */
export type Dimension = {
  param: string
  groupBy: GroupBy
  /** Segmented control option. */
  tab: string
  /** Header of the first column. */
  column: string
  /** What the first column means, shown as the column's „?“ hint. */
  hint: string
  /** Counted per course (a series with courses on two machines counts once on each). */
  perCourse: boolean
}

export const DIMENSIONS: Dimension[] = [
  {
    param: 'pristroje',
    groupBy: 'Machine',
    tab: 'Přístroje',
    column: 'Přístroj',
    hint: 'Ozařovací přístroj kurzu. „Nezadáno“ = kurz bez přístroje nebo série bez kurzu.',
    perCourse: true,
  },
  {
    param: 'lokality',
    groupBy: 'Site',
    tab: 'Lokality',
    column: 'Lokalita',
    hint: 'Lokalita kurzu. „Nezadáno“ = kurz bez lokality nebo série bez kurzu.',
    perCourse: true,
  },
  {
    param: 'techniky',
    groupBy: 'Technique',
    tab: 'Techniky',
    column: 'Technika',
    hint: 'Technika ozařování kurzu. „Nezadáno“ = kurz bez techniky nebo série bez kurzu.',
    perCourse: true,
  },
  {
    param: 'lekari',
    groupBy: 'Physician',
    tab: 'Lékaři (konturace)',
    column: 'Lékař',
    hint: 'Lékař přiřazený ke konturaci série; když přiřazený není, ten, kdo konturaci dokončil. „Nezadáno“ = nikdo.',
    perCourse: false,
  },
  {
    param: 'fyzici',
    groupBy: 'Physicist',
    tab: 'Fyzici (plánování)',
    column: 'Fyzik',
    hint: 'Fyzik přiřazený k plánování série (sloupec Plánuje); když přiřazený není, ten, kdo plánování dokončil. „Nezadáno“ = nikdo.',
    perCourse: false,
  },
]

export const DIMENSION_PARAMS = DIMENSIONS.map((d) => d.param)

export const dimensionOf = (param: string) => DIMENSIONS.find((d) => d.param === param) ?? DIMENSIONS[0]

export const isUnset = (r: StatRow) => r.id === null

/** One dimension's rows („Aktuální stav“); while the next dimension loads, the previous rows stay (dimmed). */
export function useStatistics(groupBy: GroupBy) {
  return $api.useQuery('get', '/api/statistics', { params: { query: { groupBy } } }, { placeholderData: keepPreviousData })
}

/**
 * Totals over all series. Per-course dimensions count a series under each of its machines/sites/techniques, so their
 * sums overcount; the physicist grouping puts every series in exactly one row, so its sums are the real totals.
 * Courses belong to exactly one row in every grouping.
 */
export function useTotals() {
  const { data } = $api.useQuery('get', '/api/statistics', { params: { query: { groupBy: 'Physicist' } } })
  if (!data) return undefined
  return data.reduce(
    (t, r) => ({ series: t.series + r.seriesCount, active: t.active + r.activeSeriesCount, courses: t.courses + r.courseCount }),
    { series: 0, active: 0, courses: 0 },
  )
}

/** Active series desc, then all series desc, then the label; „Nezadáno“ last. */
export function sortRows(rows: StatRow[]) {
  return [...rows].sort(
    (a, b) =>
      Number(isUnset(a)) - Number(isUnset(b)) ||
      b.activeSeriesCount - a.activeSeriesCount ||
      b.seriesCount - a.seriesCount ||
      a.label.localeCompare(b.label, 'cs'),
  )
}

/** Czech plural: 1 série, 2 série, 5 sérií. */
export function plural(n: number, one: string, few: string, many: string) {
  const word = n === 1 ? one : n >= 2 && n <= 4 ? few : many
  return `${n.toLocaleString('cs-CZ')} ${word}`
}

/** CSV for Excel (semicolons, BOM): the first line is the header. */
export function downloadCsvLines(fileName: string, lines: (string | number)[][]) {
  const cell = (v: string | number) => {
    const s = String(v)
    return /[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  const text = lines.map((l) => l.map(cell).join(';')).join('\r\n')
  const url = URL.createObjectURL(new Blob(['﻿' + text], { type: 'text/csv;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = fileName
  a.click()
  URL.revokeObjectURL(url)
}

/** „Aktuální stav“ CSV, rows in the table's default order. */
export function downloadCsv(dimension: Dimension, rows: StatRow[]) {
  downloadCsvLines(`statistiky-stav-${dimension.param}.csv`, [
    [dimension.column, 'Aktivní série', 'Série celkem', 'Kurzy'],
    ...sortRows(rows).map((r) => [r.label, r.activeSeriesCount, r.seriesCount, r.courseCount]),
  ])
}

// ---- Access statistics (archived series with a simulation date) ----

export type { MatrixRow, Scope } from './access'

/**
 * The page's views. `?podle=` keeps the old values working: pristroje, lokality, fyzici and lekari open the Access
 * statistics (fyzici/lekari = „Plány – statistika“ for that group), stav and techniky the current-state view.
 */
export type View = 'pristroje' | 'lokality' | 'plany' | 'stav'
export const PODLE_PARAMS = ['pristroje', 'lokality', 'fyzici', 'lekari', 'stav', 'techniky'] as const
export type Podle = (typeof PODLE_PARAMS)[number]

export const VIEWS: { value: View; label: string }[] = [
  { value: 'pristroje', label: 'Přístroje' },
  { value: 'lokality', label: 'Lokality' },
  { value: 'plany', label: 'Plány – statistika' },
  { value: 'stav', label: 'Aktuální stav' },
]

export const viewOf = (podle: Podle): View =>
  podle === 'fyzici' || podle === 'lekari' ? 'plany' : podle === 'techniky' ? 'stav' : podle

export const PEOPLE: { value: 'fyzici' | 'lekari'; people: People; label: string; column: string }[] = [
  { value: 'fyzici', people: 'Physicists', label: 'Fyzici', column: 'Fyzik' },
  { value: 'lekari', people: 'Physicians', label: 'Lékaři', column: 'Lékař' },
]

export const PERIODS: { value: 'mesic' | 'rok'; period: Period; label: string }[] = [
  { value: 'mesic', period: 'Month', label: 'Měsíc' },
  { value: 'rok', period: 'Year', label: 'Rok' },
]

/** `?rok=`: empty = the app's current year (server today), `vse` = every year, else the year. */
export const ALL_YEARS = 'vse'

/**
 * Every archived series (the list API pages by at most 500, so all pages are loaded). Under the `series` key, so any
 * series change refreshes it; the statistics are computed from it in the browser (`access.ts`).
 */
export function useArchivedSeries() {
  return useQuery({
    queryKey: ['series', 'archived-all'],
    queryFn: async () => {
      const pageSize = 500
      const first = await unwrap(api.GET('/api/series', { params: { query: { filter: 'Archived', page: 1, pageSize } } }))
      const items = [...first.items]
      for (let page = 2; items.length < first.total; page++) {
        const next = await unwrap(api.GET('/api/series', { params: { query: { filter: 'Archived', page, pageSize } } }))
        if (next.items.length === 0) break
        items.push(...next.items)
      }
      return items
    },
    staleTime: 30_000,
  })
}

/** The year to count: `?rok=` or the app's current year; null = every year. */
function yearOf(rok: string, today: string, allowAll: boolean) {
  if (rok === ALL_YEARS) return allowAll ? null : Number(today.slice(0, 4))
  return /^\d{4}$/.test(rok) ? Number(rok) : Number(today.slice(0, 4))
}

export function useCourseStatistics(by: By, rok: string) {
  const query = useArchivedSeries()
  const today = useAppToday()
  const year = yearOf(rok, today, true)
  const data = useMemo(() => (query.data ? courseStatistics(query.data, by, year) : undefined), [query.data, by, year])
  return { data, error: query.error, isPlaceholderData: false }
}

export function usePlanStatistics(people: People, period: Period, rok: string) {
  const query = useArchivedSeries()
  const today = useAppToday()
  const year = yearOf(rok, today, false)!
  const data = useMemo(() => (query.data ? planStatistics(query.data, people, period, year) : undefined), [query.data, people, period, year])
  return { data, error: query.error, isPlaceholderData: false }
}

const MONTHS = ['leden', 'únor', 'březen', 'duben', 'květen', 'červen', 'červenec', 'srpen', 'září', 'říjen', 'listopad', 'prosinec']
export const monthName = (month: number, year: number) => `${MONTHS[month - 1]} ${year}`

/** Matrix headers: the techniques, „Nevyplněno“, „Celkem“. */
export const matrixHeader = (techniques: string[]) => [...techniques, 'Nevyplněno', 'Celkem']
export const matrixValues = (r: MatrixRow) => [...r.counts, r.unset, r.total]

/** The rule line under the filters (AC: the simulation date decides the month/year). */
export function scopeNote(scope: Scope) {
  const left: string[] = []
  if (scope.archivedWithoutSimulation > 0)
    left.push(`${plural(scope.archivedWithoutSimulation, 'archivovaná série', 'archivované série', 'archivovaných sérií')} bez data simulace`)
  if (scope.cancelled > 0) left.push(`${plural(scope.cancelled, 'zrušená série', 'zrušené série', 'zrušených sérií')} (plánuje „Zrušeno“)`)
  return left.length ? `Nepočítá se: ${left.join(' a ')}.` : ''
}
