import {
  announce,
  createRovingFocus,
  createTransfer,
  definePrimitive,
  dispatch,
  type ChangeSource,
  type TransferDraft,
  type TransferLists,
  type TransferMessage,
} from '@ui-sdk/core'

export type KanbanColumnDef = { id: string; label: string }
export type KanbanCardDef = { id: string; column: string; label: string }

export type KanbanMoveReason = 'drag' | 'move-key' | 'imperative'
export type KanbanMoveDetails = { source: ChangeSource; reason: KanbanMoveReason }
export type KanbanOpenDetails = { source: ChangeSource; reason: 'item-press' | 'imperative' }

/** `false`, a throw or a rejected promise refuses the move and the card goes back; an Error's message is announced. */
export type KanbanMoveResult = boolean | void | Promise<boolean | void>

export type KanbanOptions = {
  columns?: KanbanColumnDef[]
  cards?: KanbanCardDef[]
  onMoveRequest?: (cardId: string, from: string, to: string, details: KanbanMoveDetails) => KanbanMoveResult
  onOpen?: (cardId: string, details: KanbanOpenDetails) => void
  /** Why a card can't go from one column to another, or null when it can. A drag skips refused columns and shows them as such. */
  moveRefusal?: (cardId: string, from: string, to: string) => string | null
  /** A pointer drag was released over a refused column, so the card went back. */
  onRefusedDrop?: (cardId: string, column: string, reason: string) => void
}

type Pending = Record<string, { to: string; index: number }>

/** A card part's state. `from` is the column it was picked up in, while it moves. */
export type KanbanCardState = { moving: boolean; dragging: boolean; pending: boolean; from: string | null }

/**
 * A column part's state. While a card moves, `drop` says how this column takes it: the card's own column (`source`),
 * one it may go to (`allowed`) or one it may not (`refused`, `refusal` says why). `dropTarget`: the card would land here now.
 */
export type KanbanColumnState = {
  count: number
  dropTarget: boolean
  drop: 'source' | 'allowed' | 'refused' | null
  refusal: string | null
}

/** What an agent reads in `agent.snapshot()`. */
export type KanbanBoardSnapshot = { id: string; label: string; cards: { id: string; label: string }[] }[]

function group(columns: KanbanColumnDef[], cards: KanbanCardDef[], pending: Pending): TransferLists {
  const lists: TransferLists = Object.fromEntries(columns.map((c) => [c.id, [] as string[]]))
  // A pending card waits at its drop slot only until the data has it in the target column (an optimistic update):
  // from then on it sits where the data's order puts it, so the save and the refetch don't make it jump again.
  const settled = (card: KanbanCardDef) => !pending[card.id] || pending[card.id].to === card.column
  for (const card of cards) if (settled(card)) lists[card.column]?.push(card.id)
  for (const [id, { to, index }] of Object.entries(pending)) {
    if (cards.find((c) => c.id === id)?.column === to) continue
    lists[to]?.splice(index, 0, id)
  }
  return lists
}

function describe(columns: KanbanColumnDef[], cards: KanbanCardDef[], lists: TransferLists): KanbanBoardSnapshot {
  const labels = new Map(cards.map((c) => [c.id, c.label]))
  return columns.map((c) => ({
    id: c.id,
    label: c.label,
    cards: (lists[c.id] ?? []).map((id) => ({ id, label: labels.get(id) ?? id })),
  }))
}

function columnState<S extends { moving: TransferDraft | null }>(
  state: S,
  api: { transfer: { lists: (state: S) => TransferLists }; refusalOf: (cardId: string, to: string) => string | null },
  key: string,
): KanbanColumnState {
  const count = api.transfer.lists(state)[key]?.length ?? 0
  const moving = state.moving
  if (!moving) return { count, dropTarget: false, drop: null, refusal: null }
  if (moving.from === key) return { count, dropTarget: false, drop: 'source', refusal: null }
  const refusal = api.refusalOf(moving.key, key)
  return { count, dropTarget: !!moving.lists[key]?.includes(moving.key), drop: refusal ? 'refused' : 'allowed', refusal }
}

const fold = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .trim()

function find<T extends { id: string; label: string }>(all: T[], query: string, what: string): T {
  const byId = all.find((x) => x.id === query)
  if (byId) return byId
  const q = fold(String(query))
  const exact = all.filter((x) => fold(x.label) === q)
  if (exact.length === 1) return exact[0]
  const hits = all.filter((x) => fold(x.label).includes(q))
  if (hits.length === 1) return hits[0]
  if (!hits.length) throw new Error(`${what} „${query}“ na nástěnce není. Možnosti: ${all.slice(0, 12).map((x) => x.label).join(', ')}${all.length > 12 ? ', …' : ''}.`)
  throw new Error(`„${query}“ odpovídá ${hits.length} položkám: ${hits.slice(0, 8).map((x) => x.label).join(', ')}. Upřesněte.`)
}

function czechMessage({ type, label, list, position, total }: TransferMessage, targets: string[], blocked: string | null): string {
  switch (type) {
    case 'grab': {
      const where = targets.length ? `Lze ji položit do sloupce ${targets.join(', ')}.` : `Teď ji nelze přesunout. ${blocked ?? ''}`
      return `${label} zvednuta, sloupec ${list}. ${where} Šipkami vlevo a vpravo vyberte sloupec, mezerníkem nebo Enterem položte, Escape přesun zruší.`
    }
    case 'move':
      return `${label}: sloupec ${list}, pozice ${position} z ${total}.`
    case 'drop':
      return `${label} položena do sloupce ${list}.`
    case 'cancel':
      return `Přesun karty ${label} zrušen.`
  }
}

/** Kanban board: columns of cards; moving a card to another column is a request the app may refuse. */
export const kanban = definePrimitive({
  name: 'kanban',
  options: {
    columns: 'value',
    cards: 'value',
    onMoveRequest: 'action',
    onOpen: 'callback',
    moveRefusal: 'callback',
    onRefusedDrop: 'callback',
  },
  controlled: ['board'],
  state: (options: KanbanOptions) => {
    const columns = options.columns ?? []
    const cards = options.cards ?? []
    const lists = group(columns, cards, {})
    return {
      lists,
      moving: null as TransferDraft | null,
      focused: null as string | null,
      pending: {} as Pending,
      board: describe(columns, cards, lists),
    }
  },
  api: (context) => {
    const { store } = context
    const opts = () => context.options()
    const cards = () => opts().cards ?? []
    const columns = () => opts().columns ?? []
    const cardLabel = (id: string) => cards().find((c) => c.id === id)?.label ?? id
    const columnLabel = (id: string) => columns().find((c) => c.id === id)?.label ?? id

    const recompute = () => {
      const lists = group(columns(), cards(), store.get().pending)
      store.set({ lists, board: describe(columns(), cards(), lists) })
    }
    context.onOptions(recompute)

    // dispatch() works out who caused a change (keyboard, pointer, agent) like createChange does.
    const sourceOf = (reason: string, event?: Event): ChangeSource => {
      let source: ChangeSource = 'programmatic'
      const probe = { onProbe: (_value: unknown, details: { source: ChangeSource }) => void (source = details.source) }
      dispatch({ options: () => probe }, 'onProbe', null, { reason, event })
      return source
    }

    const columnOf = (cardId: string) => {
      const { moving, lists } = store.get()
      if (moving?.key === cardId) return moving.from
      return Object.entries(lists).find(([, ids]) => ids.includes(cardId))?.[0] ?? cards().find((c) => c.id === cardId)?.column ?? ''
    }
    const refusalOf = (cardId: string, to: string): string | null => {
      const from = columnOf(cardId)
      return to === from ? null : (opts().moveRefusal?.(cardId, from, to) ?? null)
    }

    const refusal = (cardId: string, to: string, error?: unknown) =>
      error instanceof Error && error.message
        ? error
        : new Error(`Přesun karty ${cardLabel(cardId)} do sloupce ${columnLabel(to)} byl odmítnut.`)

    const setPending = (cardId: string, entry?: { to: string; index: number }) => {
      const pending = { ...store.get().pending }
      if (entry) pending[cardId] = entry
      else delete pending[cardId]
      store.set({ pending })
      recompute()
    }

    type Outcome = { accepted: false; error: Error } | { accepted: true; settled: Promise<void> }

    function request(cardId: string, from: string, to: string, reason: KanbanMoveReason, event?: Event, index = 0): Outcome {
      const handler = opts().onMoveRequest
      let result: KanbanMoveResult
      try {
        result = handler ? handler(cardId, from, to, { source: sourceOf(reason, event), reason }) : true
      } catch (error) {
        const err = refusal(cardId, to, error)
        announce(`Nelze přesunout. ${err.message}`, { priority: 'assertive' })
        return { accepted: false, error: err }
      }
      if (result === false) {
        const err = refusal(cardId, to)
        announce(err.message, { priority: 'assertive' })
        return { accepted: false, error: err }
      }
      if (!(result instanceof Promise)) {
        const lists = { ...store.get().lists }
        for (const id of Object.keys(lists)) lists[id] = lists[id].filter((k) => k !== cardId)
        lists[to] = [...(lists[to] ?? [])]
        lists[to].splice(index, 0, cardId)
        store.set({ lists, board: describe(columns(), cards(), lists) })
        return { accepted: true, settled: Promise.resolve() }
      }
      setPending(cardId, { to, index })
      const settled = result.then(
        (ok) => {
          if (ok === false) throw refusal(cardId, to)
        },
        (error: unknown) => {
          throw refusal(cardId, to, error)
        },
      )
      settled.then(
        () => {
          setPending(cardId)
          announce(`${cardLabel(cardId)}: přesunuto do sloupce ${columnLabel(to)}.`)
        },
        (error: Error) => {
          setPending(cardId)
          announce(`Nelze přesunout. ${error.message}`, { priority: 'assertive' })
        },
      )
      return { accepted: true, settled }
    }

    // The column under a dragging pointer: a release over a refused column says why the card went back,
    // and never drops it into the last allowed column the draft passed through.
    let hover: string | null = null
    let dragged: { key: string; from: string } | null = null
    const track = (event: PointerEvent) => {
      const el = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>('[data-kanban-column]')
      const next = el?.dataset.kanbanColumn ?? null
      if (next === hover) return
      hover = next
      // Over a refused column the slot goes home, so it never shows a landing spot the drop won't use.
      if (dragged && next && next !== dragged.from && refusalOf(dragged.key, next))
        transfer.moveTo(dragged.from, Math.max(0, store.get().lists[dragged.from]?.indexOf(dragged.key) ?? 0))
    }
    const stopTracking = () => window.removeEventListener('pointermove', track, true)
    context.onDestroy(stopTracking)

    const transfer = createTransfer(context, {
      key: 'lists',
      draft: 'moving',
      set: (_lists, d) =>
        d.from !== d.to && !(d.reason === 'drag' && hover && hover !== d.to) && request(d.key, d.from, d.to, d.reason, d.event, d.index).accepted,
      order: () => columns().map((c) => c.id),
      accepts: (key, list) => !refusalOf(key, list),
      disabled: (key) => key in store.get().pending,
      label: cardLabel,
      listLabel: columnLabel,
      message: (m) => {
        const all = columns()
        const next = all[all.findIndex((c) => c.id === columnOf(m.key)) + 1]
        const targets = all.filter((c) => c.id !== columnOf(m.key) && !refusalOf(m.key, c.id)).map((c) => c.label)
        return czechMessage(m, targets, next ? refusalOf(m.key, next.id) : null)
      },
      createAutoScroll: { edge: 72, speed: 20 },
    })

    const roving = createRovingFocus(context, {
      slot: 'card',
      key: 'focused',
      move: (event, { from, rtl }) => {
        const lists = transfer.lists(store.get())
        const order = columns().map((c) => c.id)
        const col = order.findIndex((id) => lists[id]?.includes(from.key))
        if (col < 0) return undefined
        const list = lists[order[col]]
        const i = list.indexOf(from.key)
        const all = order.flatMap((id) => lists[id] ?? [])
        const corner = event.ctrlKey || event.metaKey
        switch (event.key) {
          case 'ArrowDown':
            return list[i + 1] ?? from.key
          case 'ArrowUp':
            return list[i - 1] ?? from.key
          case 'Home':
            return corner ? all[0] : list[0]
          case 'End':
            return corner ? all[all.length - 1] : list[list.length - 1]
          case 'ArrowRight':
          case 'ArrowLeft': {
            const step = (event.key === 'ArrowRight') === !rtl ? 1 : -1
            for (let c = col + step; c >= 0 && c < order.length; c += step) {
              const next = lists[order[c]]
              if (next?.length) return next[Math.min(i, next.length - 1)]
            }
            return from.key
          }
        }
        return undefined
      },
    })

    let dragEndedAt = 0
    context.onDestroy(
      store.subscribe(() => {
        const moving = store.get().moving
        if (moving?.pointer) {
          dragEndedAt = Date.now()
          if (!dragged) {
            dragged = { key: moving.key, from: moving.from }
            hover = moving.from
            window.addEventListener('pointermove', track, true)
          }
          return
        }
        if (!dragged) return
        const { key, from } = dragged
        const over = hover
        dragged = null
        hover = null
        stopTracking()
        const reason = over && over !== from ? (opts().moveRefusal?.(key, from, over) ?? null) : null
        if (over && reason) {
          announce(`Nelze přesunout. ${reason}`, { priority: 'assertive' })
          opts().onRefusedDrop?.(key, over, reason)
        }
      }),
    )

    function open(cardId: string, reason: KanbanOpenDetails['reason'], event?: Event) {
      opts().onOpen?.(cardId, { source: sourceOf(reason, event), reason })
    }

    return {
      transfer,
      roving,
      refusalOf,
      /** Moves a card (id or label) to a column (id or label) through `onMoveRequest`. Rejects with the refusal. */
      moveCard(card: string, column: string): Promise<void> {
        const c = find(cards(), card, 'Karta')
        const to = find(columns(), column, 'Sloupec')
        const from = Object.entries(transfer.lists(store.get())).find(([, ids]) => ids.includes(c.id))?.[0] ?? c.column
        if (from === to.id) throw new Error(`Karta ${c.label} už je ve sloupci ${to.label}.`)
        if (c.id in store.get().pending) throw new Error(`Přesun karty ${c.label} ještě probíhá.`)
        const outcome = request(c.id, from, to.id, 'imperative')
        if (!outcome.accepted) throw outcome.error
        return outcome.settled
      },
      /** Opens a card (id or label), like Enter or a click. */
      openCard(card: string) {
        open(find(cards(), card, 'Karta').id, 'imperative')
      },
      items: () => cards().map((c) => ({ value: c.id, label: c.label })),
      press(cardId: string, event?: Event) {
        // A pointer drag ends with a click on the captured card; that click isn't an open.
        if (store.get().moving || Date.now() - dragEndedAt < 400) return
        open(cardId, 'item-press', event)
      },
      keydown(event: KeyboardEvent, el: HTMLElement, cardId: string) {
        if (event.key === 'Enter' && !store.get().moving) {
          event.preventDefault()
          open(cardId, 'item-press', event)
          return
        }
        if (transfer.keydown(event, cardId)) return
        roving.keydown(event, el)
      },
    }
  },
  slots: (slot) => ({
    root: slot<object, { lists: TransferLists; moving: string | null; pointer: boolean; settling: boolean }>({
      role: 'group',
      state: (state, { api }) => ({
        lists: api.transfer.lists(state),
        moving: state.moving?.key ?? null,
        pointer: !!state.moving?.pointer,
        settling: Object.keys(state.pending).length > 0,
      }),
      attrs: (state) => ({ 'aria-roledescription': 'nástěnka', 'data-board-moving': state.moving ? '' : undefined }),
    }),
    help: slot({
      attrs: (_state, part) => ({ id: `${part.id}-help`, hidden: '' }),
    }),
    column: slot<{ value: string; label: string }, KanbanColumnState>({
      props: { value: 'string', label: 'string' },
      role: 'group',
      state: (state, { api, key }) => columnState(state, api, key),
      attrs: (state, part) => {
        const s = columnState(state, part.api, part.key)
        const flag = (on: boolean) => (on ? '' : undefined)
        return {
          'aria-label': part.props.label,
          'data-kanban-column': part.key,
          'data-drop-target': flag(s.dropTarget),
          'data-drop-allowed': flag(s.drop === 'allowed'),
          'data-drop-refused': flag(s.drop === 'refused'),
          'data-drop-source': flag(s.drop === 'source'),
        }
      },
    }),
    list: slot<{ value: string; label: string }>({
      props: { value: 'string', label: 'string' },
      role: 'listbox',
      keys: { none: 'Šipky zpracovávají karty v seznamu.' },
      attrs: (_state, part) => ({ 'aria-label': part.props.label }),
      bind: (el, { api, key }) => api.transfer.bindList(el, key),
    }),
    card: slot<{ value: string }, KanbanCardState>({
      props: { value: 'string' },
      role: 'option',
      focus: 'roving',
      state: (state, { api, key }) => ({
        moving: api.transfer.moving(state, key),
        dragging: api.transfer.dragging(state, key),
        pending: key in state.pending,
        from: state.moving?.key === key ? state.moving.from : null,
      }),
      attrs: (state, part) => ({
        'aria-selected': String(part.api.transfer.moving(state, part.key)),
        'aria-describedby': `${part.id}-help`,
        'aria-busy': part.key in state.pending ? 'true' : undefined,
        tabindex: part.api.roving.tabIndex(state, part),
        'data-kanban-card': part.key,
        'data-moving': part.api.transfer.moving(state, part.key) && !state.moving?.pointer ? '' : undefined,
        'data-dragging': part.api.transfer.dragging(state, part.key) ? '' : undefined,
        'data-pending': part.key in state.pending ? '' : undefined,
      }),
      press: ({ api, key }, event) => api.press(key, event),
      on: {
        keydown: (event, { el, api, key }) => {
          if (el) api.keydown(event as KeyboardEvent, el, key)
        },
        pointerdown: (event, { api, key }) => api.transfer.pointerdown(event as PointerEvent, key),
      },
      bind: (el, part) => {
        const cleanups = [part.api.roving.bind(el, part), part.api.transfer.bindItem(el, part.key)]
        return () => cleanups.forEach((cleanup) => cleanup())
      },
    }),
  }),
  agent: {
    actions: ['moveCard', 'openCard'],
    items: (api) => api.items(),
  },
})

export type KanbanPrimitive = typeof kanban
