import {
  byCell,
  createChange,
  createGridFocus,
  definePrimitive,
  dispatch,
  selects,
  type ChangeDetails,
  type GridCell,
} from '@ui-sdk/core'

export type SortDirection = 'asc' | 'desc'
export type TableSort = { column: string; direction: SortDirection } | null

/** What the agent sees of a column. */
export type TableColumnInfo = { id: string; label: string; sortable: boolean }
/** What the agent sees of a row: its id and the plain text of each column. */
export type TableRowInfo = { id: string; label: string; values: Record<string, string> }

export type SortReason = 'item-press' | 'imperative'
export type RowReason = 'item-press' | 'list-navigation' | 'imperative'

export type DataTableOptions = {
  columns: TableColumnInfo[]
  rows: TableRowInfo[]
  expandable?: boolean
  selectable?: boolean
  openOnClick?: boolean
  sort?: TableSort
  defaultSort?: TableSort
  onSortChange?: (sort: TableSort, details: ChangeDetails<SortReason>) => void
  value?: string | null
  defaultValue?: string | null
  onValueChange?: (rowId: string | null, details: ChangeDetails<RowReason>) => void
  expanded?: string[]
  defaultExpanded?: string[]
  onExpandedChange?: (rowIds: string[], details: ChangeDetails<RowReason>) => void
  onOpenRow?: (rowId: string, details: ChangeDetails<RowReason>) => void
}

/** How many rows the snapshot lists inline; the rest come from `query`. */
const SNAPSHOT_ROWS = 10

const GRID_KEYS = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'mod+Home', 'mod+End', 'PageUp', 'PageDown']

const compact = (row: TableRowInfo) => ({ id: row.id, ...row.values })

const fromControl = (event?: Event) => event?.target instanceof Element && !!event.target.closest('button, a, input')

export const dataTable = definePrimitive({
  name: 'data-table',
  options: {
    columns: 'value',
    rows: 'value',
    expandable: 'boolean',
    selectable: 'boolean',
    openOnClick: 'boolean',
    sort: 'value',
    defaultSort: 'value',
    onSortChange: 'callback',
    value: 'value',
    defaultValue: 'value',
    onValueChange: 'callback',
    expanded: 'list',
    defaultExpanded: 'list',
    onExpandedChange: 'callback',
    onOpenRow: 'callback',
  },
  // Declared so the agent snapshot shows them, not because a parent controls all of them.
  controlled: ['sort', 'value', 'expanded', 'columns', 'rowCount', 'rows'],
  state: (options: DataTableOptions) => ({
    sort: options.sort ?? options.defaultSort ?? null,
    value: options.value ?? options.defaultValue ?? null,
    expanded: options.expanded ?? options.defaultExpanded ?? [],
    columns: options.columns,
    rowCount: options.rows.length,
    rows: options.rows.slice(0, SNAPSHOT_ROWS).map(compact),
    expandable: !!options.expandable,
    selectable: !!options.selectable,
    active: null as GridCell | null,
  }),
  sync: (options) => ({
    columns: options.columns,
    rowCount: options.rows.length,
    rows: options.rows.slice(0, SNAPSHOT_ROWS).map(compact),
    expandable: !!options.expandable,
    selectable: !!options.selectable,
    ...(options.sort === undefined ? {} : { sort: options.sort }),
    ...(options.value === undefined ? {} : { value: options.value }),
    ...(options.expanded === undefined ? {} : { expanded: options.expanded }),
  }),
  api: (context) => {
    const change = createChange(context)
    const offset = () => (context.options().expandable ? 1 : 0)
    const grid = createGridFocus(context, {
      key: 'active',
      rows: () => context.options().rows.length + 1,
      cols: () => context.options().columns.length + offset(),
    })

    const findRow = (ref: string) => {
      const rows = context.options().rows
      const wanted = String(ref).trim().toLowerCase()
      const partial = rows.filter((r) => r.label.toLowerCase().includes(wanted))
      // A partial match must be unique: opening the wrong patient's series is worse than asking again.
      if (partial.length > 1 && !rows.some((r) => r.id === String(ref) || r.label.toLowerCase() === wanted)) {
        throw new Error(`"${ref}" matches ${partial.length} rows: ${partial.slice(0, 8).map((r) => `${r.id} (${r.label})`).join(', ')}. Use the row id.`)
      }
      const row =
        rows.find((r) => r.id === String(ref)) ?? rows.find((r) => r.label.toLowerCase() === wanted) ?? partial[0]
      if (!row) {
        const some = rows.slice(0, 5).map((r) => `${r.id} (${r.label})`)
        throw new Error(`No row "${ref}". ${rows.length} rows, e.g. ${some.join(', ')}.`)
      }
      return row.id
    }

    const sortBy = (columnId: string, direction?: SortDirection | 'none' | null, event?: Event) => {
      const column = context.options().columns.find((c) => c.id === columnId || c.label.toLowerCase() === String(columnId).toLowerCase())
      if (!column) {
        const ids = context.options().columns.filter((c) => c.sortable).map((c) => `${c.id} (${c.label})`)
        throw new Error(`No column "${columnId}". Sortable columns: ${ids.join(', ')}.`)
      }
      if (!column.sortable) throw new Error(`Column "${column.label}" can't be sorted.`)
      if (direction !== undefined && direction !== null && direction !== 'none' && direction !== 'asc' && direction !== 'desc') {
        throw new Error(`Direction must be "asc", "desc" or "none", not "${direction}".`)
      }
      const next: TableSort = !direction || direction === 'none' ? null : { column: column.id, direction }
      return change('sort', next, { reason: event ? 'item-press' : 'imperative', event })
    }

    /** asc → desc → none, as a header press does. */
    const cycleSort = (columnId: string, event?: Event) => {
      const current = context.store.get().sort
      const direction = current?.column !== columnId ? 'asc' : current.direction === 'asc' ? 'desc' : 'none'
      return sortBy(columnId, direction, event)
    }

    const selectRow = (rowId: string | null, event?: Event) => {
      if (!context.options().selectable) throw new Error('This table has no row selection.')
      const id = rowId === null ? null : findRow(rowId)
      return change('value', id, { reason: event ? 'item-press' : 'imperative', event })
    }

    const openRow = (rowId: string, event?: Event) => {
      const id = findRow(rowId)
      dispatch(context, 'onOpenRow', id, { reason: event instanceof KeyboardEvent ? 'list-navigation' : event ? 'item-press' : 'imperative', event })
      return true
    }

    const setExpanded = (ids: string[], event?: Event) =>
      change('expanded', ids, { reason: event ? 'item-press' : 'imperative', event })

    const toggleRow = (rowId: string, open?: boolean, event?: Event) => {
      if (!context.options().expandable) throw new Error('Rows of this table have no detail to expand.')
      const id = findRow(rowId)
      const current = context.store.get().expanded
      const isOpen = current.includes(id)
      const want = open ?? !isOpen
      if (want === isOpen) return true
      return setExpanded(want ? [...current, id] : current.filter((x) => x !== id), event)
    }

    const expandAll = () => setExpanded(context.options().rows.map((r) => r.id))
    const collapseAll = () => setExpanded([])

    const cellKeydown = (event: KeyboardEvent, cell: { col: number; rowId: string }) => {
      if (grid.keydown(event)) return
      if (event.key !== 'Enter' && event.key !== ' ') return
      event.preventDefault()
      const options = context.options()
      if (options.expandable && cell.col === 0) toggleRow(cell.rowId, undefined, event)
      else if (event.key === 'Enter') openRow(cell.rowId, event)
      else if (options.selectable) selectRow(cell.rowId, event)
    }

    const cellPress = (cell: { col: number; rowId: string }, event?: Event) => {
      const options = context.options()
      if (options.expandable && cell.col === 0) return toggleRow(cell.rowId, undefined, event)
      if (options.selectable) selectRow(cell.rowId, event)
      if (options.openOnClick ?? !options.selectable) openRow(cell.rowId, event)
    }

    const headerKeydown = (event: KeyboardEvent, column: string) => {
      if (grid.keydown(event)) return
      if (event.key !== 'Enter' && event.key !== ' ') return
      event.preventDefault()
      if (column && context.options().columns.find((c) => c.id === column)?.sortable) cycleSort(column, event)
    }

    return {
      grid,
      sortBy,
      cycleSort,
      openRow,
      selectRow,
      toggleRow,
      expandAll,
      collapseAll,
      cellKeydown,
      cellPress,
      headerKeydown,
      agentItems: () => context.options().rows.map((r) => ({ value: r.id, label: r.label })),
    }
  },
  slots: (slot) => ({
    root: slot({
      role: 'grid',
      keys: { none: 'Focus stays on a cell, whose keydown handles them.' },
      attrs: (state) => ({
        'aria-rowcount': String(state.rowCount + 1),
        'aria-colcount': String(state.columns.length + (state.expandable ? 1 : 0)),
        'aria-readonly': 'true',
      }),
    }),
    row: slot<{ id: string; index: number }>({
      props: { id: 'string', index: 'number' },
      role: 'row',
      selects: selects({
        active: [],
        value: ({ props }) => [props.id],
        expanded: ({ props }) => [props.id],
      }),
      attrs: (state, { props }) => ({
        'aria-rowindex': String(props.index + 1),
        'aria-selected': state.selectable && props.index > 0 ? String(state.value === props.id) : undefined,
        'data-selected': props.index > 0 && state.value === props.id ? '' : undefined,
        'data-expanded': state.expanded.includes(props.id) ? '' : undefined,
      }),
    }),
    header: slot<{ id: string; row: number; col: number; column: string }, { sorted: SortDirection | null }>({
      props: { id: 'string', row: 'number', col: 'number', column: 'string' },
      role: 'columnheader',
      selects: selects({ active: byCell, value: [], expanded: [] }),
      keys: [...GRID_KEYS, 'Enter', ' '],
      attrs: (state, { props, api }) => {
        const sortable = state.columns.find((c) => c.id === props.column)?.sortable
        const sorted = state.sort?.column === props.column ? state.sort.direction : undefined
        return {
          tabindex: api.grid.tabIndex(state, props),
          'aria-sort': sortable ? (sorted === 'asc' ? 'ascending' : sorted === 'desc' ? 'descending' : 'none') : undefined,
          'data-sortable': sortable ? '' : undefined,
          'data-sorted': sorted,
        }
      },
      state: (state, { props }) => ({
        sorted: state.sort?.column === props.column ? state.sort.direction : null,
      }),
      // A press on a control inside the header (its „?“ hint) belongs to that control: no sort, no focus move.
      press: ({ api, props }, event) => {
        if (props.column && !fromControl(event)) api.cycleSort(props.column, event)
      },
      on: {
        keydown: (event, { api, props }) => {
          if (!fromControl(event)) api.headerKeydown(event as KeyboardEvent, props.column)
        },
        pointerdown: (event, { api, props }) => {
          if (!fromControl(event)) api.grid.focus(props, { reason: 'item-press', event })
        },
      },
      bind: (el, { api, props }) => api.grid.bind(el, props),
    }),
    cell: slot<{ id: string; row: number; col: number; rowId: string }, { expanded: boolean }>({
      props: { id: 'string', row: 'number', col: 'number', rowId: 'string' },
      role: 'gridcell',
      focus: 'roving',
      selects: selects({ active: byCell, value: [], expanded: ({ props }) => [props.rowId] }),
      keys: [...GRID_KEYS, 'Enter', ' '],
      attrs: (state, { props, api }) => ({
        tabindex: api.grid.tabIndex(state, props),
        'aria-expanded': state.expandable && props.col === 0 ? String(state.expanded.includes(props.rowId)) : undefined,
      }),
      state: (state, { props }) => ({ expanded: state.expanded.includes(props.rowId) }),
      press: ({ api, props }, event) => api.cellPress(props, event),
      on: {
        keydown: (event, { api, props }) => api.cellKeydown(event as KeyboardEvent, props),
        pointerdown: (event, { api, props }) => {
          api.grid.focus(props, { reason: 'item-press', event })
        },
        dblclick: (event, { api, props, store }) => {
          if (!(store.get().expandable && props.col === 0)) api.openRow(props.rowId, event)
        },
      },
      bind: (el, { api, props }) => api.grid.bind(el, props),
    }),
  }),
  agent: {
    actions: ['sortBy', 'openRow', 'selectRow', 'toggleRow', 'expandAll', 'collapseAll'],
    items: (api) => api.agentItems(),
  },
})

