import { Fragment, useMemo, useState, type CSSProperties, type ReactNode } from 'react'
import type { ChangeDetails } from '@ui-sdk/core'
import { createParts, usePart, usePrimitive } from '@ui-sdk/react/primitive'
import { ChevronDown, ChevronRight, ChevronsUpDown, ChevronUp } from 'lucide-react'
import { cn } from '../../lib/cn'
import {
  dataTable,
  type RowReason,
  type SortReason,
  type TableColumnInfo,
  type TableRowInfo,
  type TableSort,
} from './data-table'

export type { SortDirection, TableSort } from './data-table'
export type SortDetails = ChangeDetails<SortReason>
export type RowDetails = ChangeDetails<RowReason>

type SortValue = string | number | boolean | null | undefined

export type DataTableColumn<Row> = {
  id: string
  header: string
  cell: (row: Row) => ReactNode
  /** Plain text for the agent; defaults to the sort value. */
  text?: (row: Row) => string | null | undefined
  /** Makes the column sortable; also sorts rows on the client unless `manualSorting`. */
  sortValue?: (row: Row) => SortValue
  /** Sortable without `sortValue`, for sorting the page pushes to the API. */
  sortable?: boolean
  align?: 'start' | 'center' | 'end'
  /** Pixels as a number; `stickyColumns` needs numbers to place the frozen columns. */
  width?: number | string
  className?: string
  cellClassName?: (row: Row) => string | undefined
  cellTitle?: (row: Row) => string | undefined
}

export type DataTableProps<Row> = {
  /** Accessible name, and the table's name for the agent. */
  label: string
  columns: DataTableColumn<Row>[]
  rows: Row[]
  getRowId: (row: Row) => string | number
  /** What the agent calls a row; defaults to its column texts. */
  rowLabel?: (row: Row) => string
  sort?: TableSort
  defaultSort?: TableSort
  onSortChange?: (sort: TableSort, details: SortDetails) => void
  /** Rows arrive sorted (by the API); the table only reports `onSortChange`. */
  manualSorting?: boolean
  selectable?: boolean
  selectedId?: string | null
  defaultSelectedId?: string | null
  onSelectedChange?: (rowId: string | null, details: RowDetails) => void
  onOpenRow?: (row: Row, details: RowDetails) => void
  /** A click opens the row. Defaults to true without selection; with it, double click and Enter open. */
  openOnClick?: boolean
  renderExpanded?: (row: Row) => ReactNode
  expanded?: string[]
  defaultExpanded?: string[]
  onExpandedChange?: (rowIds: string[], details: RowDetails) => void
  expandLabel?: (row: Row, open: boolean) => string
  isRowLate?: (row: Row) => boolean
  rowClassName?: (row: Row) => string | undefined
  empty?: ReactNode
  maxHeight?: string
  /** `fixed`: columns keep their `width`, long text is cut with an ellipsis and the full text is in the cell's title. */
  layout?: 'auto' | 'fixed'
  /** Leading columns that stay put while the table scrolls sideways. */
  stickyColumns?: number
  className?: string
  tableClassName?: string
}

const parts = createParts(dataTable, { row: 'tr', header: 'th', cell: 'td' })

const collator = new Intl.Collator('cs', { numeric: true, sensitivity: 'base' })

function compare(a: SortValue, b: SortValue) {
  const empty = (v: SortValue) => v === null || v === undefined || v === ''
  if (empty(a) || empty(b)) return empty(a) === empty(b) ? 0 : empty(a) ? 1 : -1
  if (typeof a === 'number' && typeof b === 'number') return a - b
  if (typeof a === 'boolean' && typeof b === 'boolean') return Number(a) - Number(b)
  return collator.compare(String(a), String(b))
}

const alignClass = { start: 'text-left', center: 'text-center', end: 'text-right' } as const
const justifyClass = { start: 'justify-start', center: 'justify-center', end: 'justify-end' } as const

export function DataTable<Row>({
  label,
  columns,
  rows,
  getRowId,
  rowLabel,
  sort: sortProp,
  defaultSort = null,
  onSortChange,
  manualSorting = false,
  selectable = false,
  selectedId,
  defaultSelectedId = null,
  onSelectedChange,
  onOpenRow,
  openOnClick,
  renderExpanded,
  expanded: expandedProp,
  defaultExpanded = [],
  onExpandedChange,
  expandLabel = (_row, open) => (open ? 'Sbalit detail' : 'Rozbalit detail'),
  isRowLate,
  rowClassName,
  empty,
  maxHeight,
  layout = 'auto',
  stickyColumns = 0,
  className,
  tableClassName,
}: DataTableProps<Row>) {
  const [innerSort, setInnerSort] = useState<TableSort>(defaultSort)
  const [innerSelected, setInnerSelected] = useState<string | null>(defaultSelectedId)
  const [innerExpanded, setInnerExpanded] = useState<string[]>(defaultExpanded)
  const sort = sortProp !== undefined ? sortProp : innerSort
  const selected = selectedId !== undefined ? selectedId : innerSelected
  const expanded = expandedProp ?? innerExpanded
  const expandable = !!renderExpanded
  const offset = expandable ? 1 : 0

  const sortedRows = useMemo(() => {
    const column = sort && columns.find((c) => c.id === sort.column)
    if (manualSorting || !sort || !column?.sortValue) return rows
    const value = column.sortValue
    const sign = sort.direction === 'asc' ? 1 : -1
    return [...rows].sort((a, b) => {
      const va = value(a)
      const vb = value(b)
      const empties = (va ?? '') === '' || (vb ?? '') === ''
      // Empty values stay last in both directions.
      return empties ? compare(va, vb) : sign * compare(va, vb)
    })
  }, [rows, columns, sort, manualSorting])

  const columnInfo = useMemo<TableColumnInfo[]>(
    () => columns.map((c) => ({ id: c.id, label: c.header, sortable: !!(c.sortValue || c.sortable) })),
    [columns],
  )

  const { rowInfo, byId } = useMemo(() => {
    const byId = new Map<string, Row>()
    const rowInfo: TableRowInfo[] = sortedRows.map((row) => {
      const id = String(getRowId(row))
      byId.set(id, row)
      const values: Record<string, string> = {}
      for (const c of columns) {
        const text = c.text ? c.text(row) : c.sortValue ? c.sortValue(row) : undefined
        if (text !== null && text !== undefined && text !== '' && text !== false) values[c.id] = String(text)
      }
      return { id, values, label: rowLabel ? rowLabel(row) : Object.values(values).join(' · ') }
    })
    return { rowInfo, byId }
  }, [sortedRows, columns, getRowId, rowLabel])

  const handle = usePrimitive(dataTable, {
    columns: columnInfo,
    rows: rowInfo,
    expandable,
    selectable,
    openOnClick: openOnClick ?? (onOpenRow ? !selectable : false),
    sort,
    onSortChange: (next, details) => {
      onSortChange?.(next, details)
      if (!details.canceled && sortProp === undefined) setInnerSort(next)
    },
    value: selectable ? selected : undefined,
    onValueChange: (next, details) => {
      onSelectedChange?.(next, details)
      if (!details.canceled && selectedId === undefined) setInnerSelected(next)
    },
    expanded,
    onExpandedChange: (next, details) => {
      onExpandedChange?.(next, details)
      if (!details.canceled && expandedProp === undefined) setInnerExpanded(next)
    },
    onOpenRow: (id, details) => {
      const row = byId.get(id)
      if (row) onOpenRow?.(row, details)
    },
  })

  const colCount = columns.length + offset
  const fixed = layout === 'fixed'
  const EXPAND_WIDTH = 40
  const stickyLeft: (number | undefined)[] = []
  let left = expandable ? EXPAND_WIDTH : 0
  columns.forEach((c, i) => {
    if (i >= stickyColumns || typeof c.width !== 'number') return
    stickyLeft[i] = left
    left += c.width
  })
  const frozen = stickyLeft.length > 0
  const lastSticky = stickyLeft.length - 1
  const stickyCell = (i: number) =>
    stickyLeft[i] === undefined
      ? undefined
      : cn(
          'sticky z-[1] bg-surface [tr:hover>&]:bg-canvas [tr[data-selected]>&]:bg-lane',
          i === lastSticky && 'shadow-[inset_-1px_0_0_var(--color-line)]',
        )
  const cellStyle = (c: DataTableColumn<Row>, i: number, head: boolean) => {
    const style: CSSProperties = {}
    if (head && c.width !== undefined) style.width = c.width
    if (stickyLeft[i] !== undefined) style.left = stickyLeft[i]
    return style
  }
  const cellBase =
    'h-11 border-b border-line px-3 align-middle text-small whitespace-nowrap text-ink outline-none scroll-mt-10 [tbody>tr:last-child>&]:border-b-0 focus-visible:outline-2 focus-visible:outline-solid focus-visible:-outline-offset-2 focus-visible:outline-ink'

  const head = (
    <thead>
      <parts.Row id="__header" index={0}>
        {expandable && (
          <parts.Header id="0:0" row={0} col={0} column="" className={cn(headerBase, 'w-10', frozen && 'left-0 z-20')}>
            <span className="sr-only">Detail</span>
          </parts.Header>
        )}
        {columns.map((c, i) => {
          const sortable = !!(c.sortValue || c.sortable)
          return (
            <parts.Header
              key={c.id}
              id={`0:${i + offset}`}
              row={0}
              col={i + offset}
              column={c.id}
              style={cellStyle(c, i, true)}
              title={fixed ? c.header : undefined}
              className={cn(
                headerBase,
                alignClass[c.align ?? 'start'],
                sortable && 'cursor-pointer select-none hover:text-ink',
                stickyLeft[i] !== undefined && cn('z-20', i === lastSticky && 'shadow-[inset_-1px_0_0_var(--color-line)]'),
                c.className,
              )}
            >
              {(state) => (
                <span className={cn('inline-flex max-w-full items-center gap-1', justifyClass[c.align ?? 'start'])}>
                  <span className="truncate">{c.header}</span>
                  {sortable && <SortIcon sorted={state.sorted} />}
                </span>
              )}
            </parts.Header>
          )
        })}
      </parts.Row>
    </thead>
  )

  const body = (
    <tbody>
      {sortedRows.map((row, r) => {
        const id = String(getRowId(row))
        const info = rowInfo[r]
        const open = expandable && expanded.includes(id)
        const late = isRowLate?.(row) ?? false
        const lateEdge = late && 'shadow-[inset_3px_0_0_var(--color-warn)]'
        return (
          <Fragment key={id}>
            <parts.Row
              id={id}
              index={r + 1}
              data-late={late ? '' : undefined}
              className={cn(
                'transition-colors duration-[120ms] ease-(--ease-out) hover:bg-canvas data-selected:bg-lane motion-reduce:transition-none',
                (onOpenRow || selectable) && 'cursor-pointer',
                rowClassName?.(row),
              )}
            >
              {expandable && (
                <parts.Cell
                  id={`${id}:_`}
                  row={r + 1}
                  col={0}
                  rowId={id}
                  className={cn(cellBase, 'w-10 px-0 text-center', frozen && 'sticky left-0 z-[1] bg-surface [tr:hover>&]:bg-canvas [tr[data-selected]>&]:bg-lane', lateEdge)}
                >
                  <ChevronRight
                    size={16}
                    aria-hidden
                    className={cn('inline-block text-muted transition-transform duration-[120ms] ease-(--ease-out) motion-reduce:transition-none', open && 'rotate-90 text-ink')}
                  />
                  <span className="sr-only">{expandLabel(row, open)}</span>
                </parts.Cell>
              )}
              {columns.map((c, i) => (
                <parts.Cell
                  key={c.id}
                  id={`${id}:${c.id}`}
                  row={r + 1}
                  col={i + offset}
                  rowId={id}
                  title={c.cellTitle?.(row) ?? (fixed ? info.values[c.id] : undefined)}
                  style={stickyLeft[i] !== undefined ? cellStyle(c, i, false) : undefined}
                  className={cn(
                    cellBase,
                    fixed && 'overflow-hidden text-ellipsis',
                    alignClass[c.align ?? 'start'],
                    stickyCell(i),
                    i === 0 && !expandable && lateEdge,
                    c.className,
                    c.cellClassName?.(row),
                  )}
                >
                  {c.cell(row)}
                </parts.Cell>
              ))}
            </parts.Row>
            {open && renderExpanded && (
              <tr data-detail-for={id}>
                <td colSpan={colCount} className="border-b border-line bg-canvas px-3 py-2.5 [tbody>tr:last-child>&]:border-b-0">
                  {renderExpanded(row)}
                </td>
              </tr>
            )}
          </Fragment>
        )
      })}
    </tbody>
  )

  const table = usePart(
    handle,
    'root',
    {},
    {
      'aria-label': label,
      className: cn('w-full border-separate border-spacing-0', fixed && 'table-fixed', tableClassName),
      children: (
        <>
          {head}
          {body}
        </>
      ),
    },
    'table',
  )

  return (
    <div className={cn('overflow-hidden rounded-lg border border-line bg-surface shadow-card', className)}>
      <div className="overflow-auto" style={maxHeight ? { maxHeight } : undefined}>
        {table}
        {rows.length === 0 && empty}
      </div>
    </div>
  )
}

const headerBase =
  'sticky top-0 z-10 h-10 border-b border-line bg-surface px-3 align-middle text-label font-semibold whitespace-nowrap text-muted uppercase outline-none transition-colors duration-[120ms] ease-(--ease-out) focus-visible:outline-2 focus-visible:outline-solid focus-visible:-outline-offset-2 focus-visible:outline-ink motion-reduce:transition-none'

function SortIcon({ sorted }: { sorted: 'asc' | 'desc' | null }) {
  const Icon = sorted === 'asc' ? ChevronUp : sorted === 'desc' ? ChevronDown : ChevronsUpDown
  return <Icon size={14} strokeWidth={2} aria-hidden className={sorted ? 'text-ink' : 'text-line-strong'} />
}
