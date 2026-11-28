import { keepPreviousData } from '@tanstack/react-query'
import { $api, type Schemas } from '../../app/api'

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

/** One dimension's rows; while the next dimension loads, the previous rows stay (dimmed). */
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

/** CSV for Excel (semicolons, BOM), rows in the table's default order. */
export function downloadCsv(dimension: Dimension, rows: StatRow[]) {
  const cell = (v: string | number) => {
    const s = String(v)
    return /[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  const lines = [
    [dimension.column, 'Aktivní série', 'Série celkem', 'Kurzy'],
    ...sortRows(rows).map((r) => [r.label, r.activeSeriesCount, r.seriesCount, r.courseCount]),
  ].map((l) => l.map(cell).join(';'))
  const url = URL.createObjectURL(new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = `statistiky-${dimension.param}.csv`
  a.click()
  URL.revokeObjectURL(url)
}
