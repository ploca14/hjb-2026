import { Fragment, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import type { ChangeDetails } from '@ui-sdk/core'
import { createParts, usePart, usePrimitive } from '@ui-sdk/react/primitive'
import { ChevronDown, ChevronRight, ChevronsUpDown, ChevronUp } from 'lucide-react'
import { cn } from '../../lib/cn'
import { InfoHint } from '../ui/InfoHint'
import {
  dataTable,
  type RowReason,
  type SortReason,
  type TableColumnInfo,
  type TableRowInfo,
  type TableSort,
} from './data-table'
import { useViewportSticky } from './viewport-sticky'

export type { SortDirection, TableSort } from './data-table'
export type SortDetails = ChangeDetails<SortReason>
export type RowDetails = ChangeDetails<RowReason>

type SortValue = string | number | boolean | null | undefined

export type DataTableColumn<Row> = {
  id: string
  header: string
  /** What a non-obvious header means: a „?“ next to it explains it (and replaces the header's native title). */
  headerHint?: string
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
  /** Placeholder while `loading`; defaults to a text bar. */
  skeleton?: ReactNode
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
  /** Where the row leads: Ctrl/⌘/Shift + click, Ctrl + Enter and a middle click open it in a new tab, like a link. */
  rowHref?: (row: Row) => string
  renderExpanded?: (row: Row) => ReactNode
  expanded?: string[]
  defaultExpanded?: string[]
  onExpandedChange?: (rowIds: string[], details: RowDetails) => void
  expandLabel?: (row: Row, open: boolean) => string
  isRowLate?: (row: Row) => boolean
  rowClassName?: (row: Row) => string | undefined
  empty?: ReactNode
  /** First load: skeleton rows in the real column layout, so nothing jumps when data arrives. */
  loading?: boolean
  /** Refetch with the old rows still shown: they fade a little, the layout stays. */
  busy?: boolean
  /** Rendered inside the card above the header (counts, column menu). */
  toolbar?: ReactNode
  /** Pinned under the rows inside the card, e.g. pagination. */
  footer?: ReactNode
  /** `compact`: 36 px rows and tighter padding, for the Access-like series list. */
  density?: 'comfortable' | 'compact'
  /**
   * Caps the table's height and scrolls it inside the card, header row sticking to the card's top. Without it the
   * table grows with the page and the header row sticks to the top of the viewport.
   */
  maxHeight?: string
  /**
   * `fixed`: columns keep their `width`, long text is cut with an ellipsis and the full text is in the cell's title.
   * Columns without a width share the rest, at least `minAutoWidth` each; below that the card scrolls sideways.
   */
  layout?: 'auto' | 'fixed'
  minAutoWidth?: number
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
  rowHref,
  renderExpanded,
  expanded: expandedProp,
  defaultExpanded = [],
  onExpandedChange,
  expandLabel = (_row, open) => (open ? 'Sbalit detail' : 'Rozbalit detail'),
  isRowLate,
  rowClassName,
  empty,
  loading = false,
  busy = false,
  toolbar,
  footer,
  density = 'comfortable',
  maxHeight,
  layout = 'auto',
  minAutoWidth = 72,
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
      if (!row) return
      const e = details.event
      const newTab = (e instanceof MouseEvent || e instanceof KeyboardEvent) && (e.ctrlKey || e.metaKey || (e instanceof MouseEvent && e.shiftKey))
      if (newTab && rowHref) window.open(rowHref(row), '_blank', 'noopener')
      else onOpenRow?.(row, details)
    },
  })

  const scroller = useRef<HTMLDivElement>(null)
  const skeleton = loading && rows.length === 0
  useViewportSticky(
    {
      subject: scroller,
      heads: (el) => Array.from(el.querySelectorAll<HTMLElement>(':scope > table > thead')),
      travel: (el, [head]) => (el.querySelector(':scope > table')?.clientHeight ?? 0) - head.offsetHeight,
      enabled: !maxHeight,
    },
    [skeleton],
  )

  const colCount = columns.length + offset
  const fixed = layout === 'fixed'
  const compact = density === 'compact'
  const EXPAND_WIDTH = compact ? 28 : 40
  const minWidth = fixed
    ? columns.reduce((sum, c) => sum + (typeof c.width === 'number' ? c.width : minAutoWidth), expandable ? EXPAND_WIDTH : 0)
    : undefined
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
  const pad = compact ? 'px-2' : 'px-3'
  // Compact headers read like Access: sentence case, no idle sort icons (they cost a column's width).
  const headerType = compact ? 'text-caption text-ink-2' : 'text-label text-muted uppercase'
  const cellBase =
    (compact ? 'h-9 px-2 ' : 'h-11 px-3 ') +
    'border-b border-line align-middle text-small whitespace-nowrap text-ink outline-none scroll-mt-[calc(var(--sticky-top,0px)+2.75rem)] [tbody>tr:last-child>&]:border-b-0 focus-visible:outline-2 focus-visible:outline-solid focus-visible:-outline-offset-2 focus-visible:outline-ink'

  const head = (
    <thead className={cn(!maxHeight && 'relative z-20')}>
      <parts.Row id="__header" index={0}>
        {expandable && (
          <parts.Header
            id="0:0"
            row={0}
            col={0}
            column=""
            style={{ width: EXPAND_WIDTH }}
            className={cn(headerBase, headerType, compact ? 'h-9 px-0' : 'h-10 px-3', frozen && 'left-0 z-20')}
          >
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
              title={fixed && !c.headerHint ? c.header : undefined}
              className={cn(
                'group/th',
                headerBase,
                headerType,
                compact ? 'h-9' : 'h-10',
                pad,
                alignClass[c.align ?? 'start'],
                sortable && 'cursor-pointer select-none hover:text-ink',
                stickyLeft[i] !== undefined && cn('z-20', i === lastSticky && 'shadow-[inset_-1px_0_0_var(--color-line)]'),
                c.className,
              )}
            >
              {(state) => (
                <span className={cn('inline-flex max-w-full items-center gap-1', justifyClass[c.align ?? 'start'])}>
                  <span className="truncate">{c.header}</span>
                  {c.headerHint && (
                    // The bubble is a DOM child of the header: reset the header's nowrap, weight and caps it would inherit.
                    <span className="inline-flex font-normal tracking-normal whitespace-normal normal-case">
                      <InfoHint label={c.header}>{c.headerHint}</InfoHint>
                    </span>
                  )}
                  {sortable && <SortIcon sorted={state.sorted} quiet={compact} />}
                </span>
              )}
            </parts.Header>
          )
        })}
      </parts.Row>
    </thead>
  )

  const skeletonBody = (
    <tbody aria-hidden>
      {Array.from({ length: 10 }, (_, r) => (
        <tr key={r}>
          {expandable && <td className={cn(cellBase, frozen && 'sticky left-0 z-[1] bg-surface')} />}
          {columns.map((c, i) => (
            <td key={c.id} style={stickyLeft[i] !== undefined ? cellStyle(c, i, false) : undefined} className={cn(cellBase, stickyCell(i))}>
              {c.skeleton ?? (
                <span
                  className="block h-3 animate-pulse rounded-sm bg-subtle motion-reduce:animate-none"
                  style={{ width: `${45 + ((r * 17 + i * 29) % 40)}%` }}
                />
              )}
            </td>
          ))}
        </tr>
      ))}
    </tbody>
  )

  const body = skeleton ? skeletonBody : (
    <tbody
      aria-busy={busy || undefined}
      className={cn('transition-opacity duration-200 ease-(--ease-out) motion-reduce:transition-none', busy && 'opacity-60')}
    >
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
              // Middle click: no autoscroll cursor, the series opens in a new tab.
              onMouseDown={rowHref ? (e) => e.button === 1 && e.preventDefault() : undefined}
              onAuxClick={
                rowHref
                  ? (e) => {
                      if (e.button !== 1) return
                      e.preventDefault()
                      window.open(rowHref(row), '_blank', 'noopener')
                    }
                  : undefined
              }
              className={cn(
                // No motion: rows swap 100+ times a day, and hover/selection follow the pointer and keys instantly.
                'hover:bg-canvas data-selected:bg-lane',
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
                  className={cn(cellBase, 'px-0 text-center', frozen && 'sticky left-0 z-[1] bg-surface [tr:hover>&]:bg-canvas [tr[data-selected]>&]:bg-lane', lateEdge)}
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
                {/* White row with an inset panel: a canvas-grey row blended into the page background. */}
                <td
                  colSpan={colCount}
                  className="border-b border-line bg-surface py-2 [tbody>tr:last-child>&]:border-b-0"
                  style={{ paddingInline: EXPAND_WIDTH }}
                >
                  <div className="rounded-md border border-line bg-canvas/50 px-2 py-1.5">{renderExpanded(row)}</div>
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
      style: minWidth ? { minWidth } : undefined,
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
    // `overflow-clip`, not hidden: a hidden card would be the scroller the header row sticks to.
    <div className={cn('overflow-clip rounded-lg border border-line bg-surface shadow-card', className)}>
      {toolbar}
      <div
        ref={scroller}
        className={cn('[scrollbar-width:thin]', maxHeight ? 'overflow-auto' : 'overflow-x-auto')}
        style={maxHeight ? { maxHeight } : undefined}
      >
        {table}
        {skeleton && (
          <span role="status" className="sr-only">
            Načítám…
          </span>
        )}
        {rows.length === 0 && !skeleton && empty}
      </div>
      {footer ? <div className="border-t border-line">{footer}</div> : null}
    </div>
  )
}

const headerBase =
  'sticky top-0 z-10 border-b border-line bg-surface align-middle font-semibold whitespace-nowrap outline-none transition-colors duration-[120ms] ease-(--ease-out) focus-visible:outline-2 focus-visible:outline-solid focus-visible:-outline-offset-2 focus-visible:outline-ink motion-reduce:transition-none'

/** `quiet`: the idle icon shows only on hover or focus. */
function SortIcon({ sorted, quiet }: { sorted: 'asc' | 'desc' | null; quiet?: boolean }) {
  const Icon = sorted === 'asc' ? ChevronUp : sorted === 'desc' ? ChevronDown : ChevronsUpDown
  return (
    <Icon
      size={14}
      strokeWidth={2}
      aria-hidden
      className={cn(
        'shrink-0',
        sorted ? 'text-ink' : 'text-line-strong',
        quiet && !sorted && 'hidden group-hover/th:inline-block group-focus-visible/th:inline-block',
      )}
    />
  )
}
