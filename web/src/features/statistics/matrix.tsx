import type { DataTableColumn } from '../../components/table/DataTable'
import { matrixHeader, matrixValues, type MatrixRow } from './statistics'

/**
 * One line of a matrix table. `group`: a section heading (a month or a year), `row`: a machine/site/person, `total`:
 * „Celkem za měsíc/rok“, `grand`: the whole table's total. `values` follow `matrixHeader(techniques)`.
 */
export type Line = { key: string; kind: 'group' | 'row' | 'total' | 'grand'; label: string; values: number[] | null; unset: boolean }

export const lineOf = (key: string, kind: Line['kind'], r: MatrixRow, label = r.label): Line => ({
  key,
  kind,
  label,
  values: matrixValues(r),
  unset: kind === 'row' && r.id === null,
})

const numberClass = (l: Line, v: number | undefined, last: boolean) =>
  l.kind !== 'row' || last ? 'font-semibold' : v === 0 || l.unset ? 'text-muted' : undefined

/**
 * Columns of a technique matrix: the name, one per technique, „Nevyplněno“, „Celkem“. Sortable rows keep „Nezadáno“
 * and the totals last (their sort value is empty).
 */
export function matrixColumns(first: { header: string; hint?: string; width: number }, techniques: string[], sortable: boolean): DataTableColumn<Line>[] {
  const header = matrixHeader(techniques)
  const sortOf = (l: Line, v: number | string | undefined) => (sortable && l.kind === 'row' && !l.unset ? v : null)
  return [
    {
      id: 'label',
      header: first.header,
      headerHint: first.hint,
      width: first.width,
      sortValue: sortable ? (l) => sortOf(l, l.label) : undefined,
      text: (l) => l.label,
      cellTitle: (l) => l.label,
      cellClassName: (l) => (l.unset ? 'text-muted italic' : l.kind === 'row' ? 'font-medium' : 'font-semibold'),
      cell: (l) => <span className="block max-w-[200px] truncate">{l.label}</span>,
    },
    ...header.map(
      (name, i): DataTableColumn<Line> => ({
        id: `c${i}`,
        header: name,
        headerHint: name === 'Nevyplněno' ? 'Kurzy bez techniky; série bez kurzu se počítá jednou.' : undefined,
        align: 'end',
        sortValue: sortable ? (l) => sortOf(l, l.values?.[i]) : undefined,
        text: (l) => (l.values ? String(l.values[i]) : ''),
        cellClassName: (l) => numberClass(l, l.values?.[i], i === header.length - 1),
        cell: (l) => (l.values ? <span className="tabular-nums">{l.values[i]!.toLocaleString('cs-CZ')}</span> : null),
      }),
    ),
  ]
}

/** Totals and section headings get a stronger top rule; a heading row is a little taller. */
export const lineClass = (l: Line) =>
  l.kind === 'group'
    ? '[&>td]:pt-4 [&>td]:text-ink'
    : l.kind === 'total'
      ? '[&>td]:border-b-line-strong'
      : l.kind === 'grand'
        ? '[&>td]:border-t [&>td]:border-t-line-strong'
        : undefined
