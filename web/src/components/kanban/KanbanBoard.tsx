import { Component, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react'
import { AnimatePresence, MotionConfig, motion, useAnimate, useReducedMotion } from 'motion/react'
import { usePart, usePrimitive, type PartProps } from '@ui-sdk/react/primitive'
import { ArrowDownToLine, Ban, ChevronLeft, ChevronRight, LoaderCircle } from 'lucide-react'
import { cn } from '../../lib/cn'
import { useViewportSticky } from '../table/viewport-sticky'
import { IconButton } from '../ui/Button'
import { kanban, type KanbanCardDef, type KanbanCardState, type KanbanColumnDef, type KanbanColumnState, type KanbanOptions } from './kanban'

export type { KanbanCardState, KanbanColumnDef, KanbanColumnState, KanbanMoveDetails, KanbanMoveResult, KanbanOpenDetails } from './kanban'

const HELP =
  'Mezerníkem kartu zvednete, šipkami vlevo a vpravo vyberete sloupec, mezerníkem nebo Enterem ji položíte, Escape přesun zruší. Enter otevře detail.'

/** Fixed column width: every column, empty or not, keeps it; the board scrolls sideways instead. */
const COLUMN_WIDTH = 'w-68'

const ease = [0.23, 1, 0.32, 1] as const
/** Cards making room for a move, and the moved card gliding to its slot: fast, so a move never feels like waiting. */
const REFLOW_MS = 280
const REFLOW_EASING = 'cubic-bezier(0.23, 1, 0.32, 1)'
const settle = { type: 'spring', stiffness: 560, damping: 24, mass: 0.8 } as const

export function KanbanColumn({
  value,
  label,
  ...props
}: { value: string; label: string } & PartProps<'section', KanbanColumnState>) {
  return usePart(kanban, 'column', { value, label }, props, 'section')
}

export function KanbanList({ value, label, ...props }: { value: string; label: string } & PartProps<'div'>) {
  return usePart(kanban, 'list', { value, label }, props, 'div')
}

/** True while `on`, and for `ms` after it turns off (so the drop and the post-save re-sort can still animate). */
function useLinger(on: boolean, ms: number) {
  const [lingering, setLingering] = useState(on)
  // Set during render, not in the effect: the reflow must be on in the same commit the move starts.
  if (on && !lingering) setLingering(true)
  useEffect(() => {
    if (on) return
    const t = setTimeout(() => setLingering(false), ms)
    return () => clearTimeout(t)
  }, [on, ms])
  return on || lingering
}

const NONE: ReadonlySet<string> = new Set()

/**
 * The columns a move touches: where the card came from and every column it has been in since, kept until the move has
 * settled (800 ms: the reflow, plus the post-save re-sort). Only their cards reflow; the rest of the board isn't measured.
 */
function MoveScope({
  host,
  cards,
  lists,
  moving,
  settling,
  children,
}: {
  host: RefObject<HTMLElement | null>
  cards: KanbanCardDef[]
  lists: Record<string, string[]>
  moving: string | null
  settling: boolean
  children: ReactNode
}) {
  const active = moving !== null || settling
  const live = useLinger(active, 800)
  const [involved, setInvolved] = useState(NONE)
  let next = involved
  if (active) {
    const add = (column: string | undefined) => {
      if (!column || next.has(column)) return
      next = new Set(next).add(column)
    }
    const at = new Map<string, string>()
    for (const [column, ids] of Object.entries(lists)) for (const id of ids) at.set(id, column)
    if (moving) {
      add(cards.find((c) => c.id === moving)?.column)
      add(at.get(moving))
    }
    // A move from code has no lift: its card sits in the new column while the data still has it in the old one.
    if (settling)
      for (const card of cards)
        if (at.get(card.id) !== card.column) {
          add(card.column)
          add(at.get(card.id))
        }
  } else if (!live && involved.size) next = NONE
  if (next !== involved) setInvolved(next)
  return (
    <FlipCards host={host} columns={next}>
      {children}
    </FlipCards>
  )
}

type FlipProps = { host: RefObject<HTMLElement | null>; columns: ReadonlySet<string>; children: ReactNode }

/**
 * Layout animation for the cards of the columns a move touches, with plain elements and the Web Animations API (FLIP):
 * where each card was just before the commit (with any running glide), where it is after, and a transform from the one
 * to the other. A card that changed column is a new element there and glides from the old one. Idle cards are plain
 * divs with no animation machinery at all; reduced motion skips it.
 */
class FlipCards extends Component<FlipProps> {
  private running = new Map<string, Animation>()

  private cardsIn(columns: ReadonlySet<string>) {
    const host = this.props.host.current
    if (!host || !columns.size) return []
    return Array.from(host.querySelectorAll<HTMLElement>('[data-kanban-column]')).flatMap((column) =>
      columns.has(column.dataset.kanbanColumn ?? '') ? Array.from(column.querySelectorAll<HTMLElement>('[data-kanban-card]')) : [],
    )
  }

  getSnapshotBeforeUpdate(prev: FlipProps): Map<string, DOMRect> | null {
    if (!prev.columns.size && !this.props.columns.size) return null
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return null
    const first = new Map<string, DOMRect>()
    for (const el of this.cardsIn(new Set([...prev.columns, ...this.props.columns]))) first.set(el.dataset.kanbanCard!, el.getBoundingClientRect())
    return first
  }

  componentDidUpdate(_prev: FlipProps, _state: unknown, first: Map<string, DOMRect> | null) {
    if (!first?.size) return
    const els = this.cardsIn(this.props.columns)
    // Measure every card at rest first (no glide running), then start the glides: no read after a write.
    for (const el of els) this.running.get(el.dataset.kanbanCard!)?.cancel()
    const last = els.map((el) => el.getBoundingClientRect())
    els.forEach((el, i) => {
      const id = el.dataset.kanbanCard!
      const from = first.get(id)
      if (!from) return
      const dx = from.left - last[i].left
      const dy = from.top - last[i].top
      if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) return
      const glide = el.animate({ transform: [`translate(${dx}px, ${dy}px)`, 'translate(0, 0)'] }, { duration: REFLOW_MS, easing: REFLOW_EASING })
      this.running.set(id, glide)
      glide.onfinish = () => {
        if (this.running.get(id) === glide) this.running.delete(id)
      }
    })
  }

  componentWillUnmount() {
    for (const glide of this.running.values()) glide.cancel()
  }

  render() {
    return this.props.children
  }
}

/**
 * While a card moves, `data-kanban-moving` on <html> hides every tooltip (index.css): a bubble left open from before the
 * lift would sit on the dragged card, and the drag preview is a copy that would carry it along.
 */
function SuppressTooltips({ on }: { on: boolean }) {
  useEffect(() => {
    if (!on) return
    const root = document.documentElement
    root.setAttribute('data-kanban-moving', '')
    return () => root.removeAttribute('data-kanban-moving')
  }, [on])
  return null
}

/** A plain element: the board reflows cards around a move itself (`FlipCards`), so an idle card carries no animation state. */
export function KanbanCard({
  value,
  column,
  children,
  className,
  ...props
}: { value: string; column: string; children: (state: KanbanCardState) => ReactNode } & Omit<
  PartProps<'div', KanbanCardState>,
  'children'
>) {
  return usePart(
    kanban,
    'card',
    { value },
    {
      ...props,
      className: cn(
        'group/card relative cursor-grab scroll-mt-[calc(var(--sticky-top,0px)+3.5rem)] rounded-lg outline-none select-none active:cursor-grabbing md:touch-none',
        'data-pending:cursor-progress',
        'focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-ink',
        // The card left behind while a pointer drags its copy is the insertion slot.
        'data-dragging:bg-brand-bg data-dragging:outline-2 data-dragging:-outline-offset-2 data-dragging:outline-brand/60 data-dragging:outline-dashed',
        typeof className === 'string' ? className : undefined,
      ),
      children: (state: KanbanCardState) => (
        <CardSurface state={state} column={column}>
          {children(state)}
        </CardSurface>
      ),
    },
    'div',
  )
}

/**
 * Hover lifts the card a pixel. On a drop it settles with a spring, and where it landed in another column a soft
 * ring ripples out. A pending move dims it under a spinner. The drag preview is a static copy, styled from its attribute.
 */
function CardSurface({ state, column, children }: { state: KanbanCardState; column: string; children: ReactNode }) {
  const [scope, animate] = useAnimate<HTMLDivElement>()
  const ripple = useRef<HTMLSpanElement>(null)
  const reduce = useReducedMotion()
  const lift = useRef<{ from: string | null } | null>(null)
  const lifted = state.moving || state.dragging
  const mountedPending = useRef(state.pending)

  useEffect(() => {
    const pulse = () => {
      if (!ripple.current) return
      animate(
        ripple.current,
        reduce ? { opacity: [0.7, 0] } : { opacity: [0.7, 0], scale: [1, 1.06] },
        { duration: reduce ? 0.5 : 0.7, ease },
      )
    }
    if (mountedPending.current) {
      // A move from code (an agent) mounts the card straight into its new column.
      mountedPending.current = false
      pulse()
    }
    if (lifted) {
      lift.current ??= { from: state.from }
      return
    }
    if (!lift.current) return
    const from = lift.current.from
    lift.current = null
    if (!reduce && scope.current) animate(scope.current, { scale: [1.03, 1], y: [-3, 0], rotate: [0.6, 0] }, settle)
    if (from && from !== column) pulse()
  }, [lifted, state.from, column, reduce, animate, scope])

  return (
    <div
      ref={scope}
      className={cn(
        // Hover comes from the outer card, which doesn't move, so the lift can't slide out from under the cursor.
        // Hover properties (translate, shadow) run at 150 ms; the keyboard lift (scale, rotate) keeps 200 ms.
        'relative rounded-lg transition-[translate,scale,rotate,box-shadow,opacity] duration-[150ms,200ms,200ms,150ms,200ms] ease-(--ease-out) motion-reduce:transition-[box-shadow,opacity] motion-reduce:duration-[150ms,200ms]',
        'group-hover/card:not-in-data-pending:not-in-data-dragging:-translate-y-px group-hover/card:not-in-data-pending:not-in-data-dragging:shadow-pop motion-reduce:translate-y-0!',
        'in-data-moving:scale-[1.02] in-data-moving:rotate-1 in-data-moving:shadow-pop',
        'in-data-dragging:opacity-0',
        'in-data-drag-preview:scale-[1.02]! in-data-drag-preview:rotate-1! in-data-drag-preview:opacity-100! in-data-drag-preview:shadow-pop!',
        'in-data-pending:opacity-60',
      )}
    >
      {children}
      <span ref={ripple} aria-hidden className="pointer-events-none absolute inset-0 rounded-lg opacity-0 ring-2 ring-brand" />
      {state.pending && (
        <span
          aria-hidden
          className="absolute top-2 right-2 grid size-6 place-items-center rounded-full bg-surface text-ink shadow-pop"
          title="Ukládám…"
        >
          <LoaderCircle size={14} className="animate-spin motion-reduce:animate-none" />
        </span>
      )}
    </div>
  )
}

function KanbanHelp({ children }: { children: string }) {
  return usePart(kanban, 'help', {}, { children }, 'div')
}

/** A pill over the column while a card moves: where it may go, or why it may not. */
function DropHint({ state, allowed }: { state: KanbanColumnState; allowed: string }) {
  const show = state.drop === 'refused' || (state.drop === 'allowed' && !state.dropTarget)
  return (
    <AnimatePresence>
      {show && (
        <motion.p
          key={state.drop}
          aria-hidden
          initial={{ opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 4, transition: { duration: 0.12, ease } }}
          transition={{ duration: 0.18, ease }}
          className={cn(
            'pointer-events-none absolute inset-x-0.5 top-full z-10 mt-2 flex items-start gap-1.5 rounded-md px-2.5 py-1.5 text-caption shadow-pop',
            state.drop === 'refused' ? 'bg-surface text-ink-2' : 'bg-ink font-medium text-on-strong',
          )}
        >
          {state.drop === 'refused' ? (
            <>
              <Ban aria-hidden size={14} className="mt-px shrink-0 text-muted" />
              <span className="line-clamp-3">{state.refusal}</span>
            </>
          ) : (
            <>
              <ArrowDownToLine aria-hidden size={14} className="mt-px shrink-0" />
              <span>{allowed}</span>
            </>
          )}
        </motion.p>
      )}
    </AnimatePresence>
  )
}

/** Edge fades and arrows show there's more board to the left or right; Shift + wheel scrolls it sideways everywhere. */
function useSideScroll(frame: React.RefObject<HTMLDivElement | null>) {
  useEffect(() => {
    const host = frame.current
    const scroller = host?.firstElementChild
    if (!host || !(scroller instanceof HTMLElement)) return
    const update = () => {
      const max = scroller.scrollWidth - scroller.clientWidth
      host.toggleAttribute('data-can-left', scroller.scrollLeft > 2)
      host.toggleAttribute('data-can-right', scroller.scrollLeft < max - 2)
    }
    const wheel = (event: WheelEvent) => {
      if (!event.shiftKey || event.deltaX !== 0 || event.deltaY === 0) return
      if (scroller.scrollWidth <= scroller.clientWidth) return
      event.preventDefault()
      scroller.scrollLeft += event.deltaY
    }
    update()
    const resize = new ResizeObserver(update)
    resize.observe(scroller)
    scroller.addEventListener('scroll', update, { passive: true })
    scroller.addEventListener('wheel', wheel, { passive: false })
    return () => {
      resize.disconnect()
      scroller.removeEventListener('scroll', update)
      scroller.removeEventListener('wheel', wheel)
    }
  }, [frame])
}

/** Scrolls by the columns that fit, at least one, so the arrows page through the board. */
function page(frame: HTMLElement | null, direction: 1 | -1) {
  const scroller = frame?.firstElementChild
  const column = scroller?.querySelector<HTMLElement>('[data-kanban-column]')
  if (!(scroller instanceof HTMLElement) || !column) return
  const step = column.offsetWidth + parseFloat(getComputedStyle(scroller).columnGap || '0')
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  scroller.scrollBy({ left: direction * step * Math.max(1, Math.floor(scroller.clientWidth / step)), behavior: reduce ? 'instant' : 'smooth' })
}

const edge =
  'pointer-events-none invisible absolute inset-y-0 z-20 flex w-14 items-start opacity-0 transition-[opacity,visibility] duration-200 ease-(--ease-out)'
// Gone while a card moves, so a drag to the board's edge reaches the scroller under it and scrolls the board.
const arrow = cn(
  'pointer-events-auto sticky top-[calc(50dvh-1.25rem)] my-14 rounded-full border border-line-strong bg-surface shadow-pop',
  'group-has-[[data-board-moving]]/board:pointer-events-none group-has-[[data-board-moving]]/board:opacity-0',
)

function BoardFrame({ className, arrows = false, children }: { className?: string; arrows?: boolean; children: ReactNode }) {
  const frame = useRef<HTMLDivElement>(null)
  useSideScroll(frame)
  return (
    <div ref={frame} className={cn('group/board relative flex min-w-0', className)}>
      {children}
      <div
        aria-hidden={!arrows || undefined}
        className={cn(edge, 'left-0 justify-start bg-linear-to-r from-canvas to-transparent group-data-can-left/board:visible group-data-can-left/board:opacity-100')}
      >
        {arrows && <IconButton aria-label="Posunout nástěnku doleva" icon={ChevronLeft} variant="secondary" onClick={() => page(frame.current, -1)} className={arrow} />}
      </div>
      <div
        aria-hidden={!arrows || undefined}
        className={cn(edge, 'right-0 justify-end bg-linear-to-l from-canvas to-transparent group-data-can-right/board:visible group-data-can-right/board:opacity-100')}
      >
        {arrows && <IconButton aria-label="Posunout nástěnku doprava" icon={ChevronRight} variant="secondary" onClick={() => page(frame.current, 1)} className={arrow} />}
      </div>
    </div>
  )
}

/** Columns grow with their cards and the page scrolls; only the sideways overflow scrolls here. */
const scrollerClass = 'flex min-w-0 flex-1 snap-x snap-proximity items-stretch gap-3 overflow-x-auto overscroll-x-contain pb-3 data-board-moving:snap-none'
const columnClass = cn(COLUMN_WIDTH, 'relative flex flex-none snap-start flex-col gap-2 rounded-lg bg-lane p-1.5')

export type KanbanBoardProps<T> = {
  'aria-label': string
  columns: KanbanColumnDef[]
  items: T[]
  getId: (item: T) => string
  getColumn: (item: T) => string
  getLabel: (item: T) => string
  renderCard: (item: T, state: KanbanCardState) => ReactNode
  renderColumnHeader?: (column: KanbanColumnDef, info: { items: T[]; state: KanbanColumnState }) => ReactNode
  onMoveRequest?: KanbanOptions['onMoveRequest']
  onOpen?: KanbanOptions['onOpen']
  /** Why a card can't go there, or null. Refused columns dim with the reason while a card moves, and don't take it. */
  moveRefusal?: KanbanOptions['moveRefusal']
  onRefusedDrop?: KanbanOptions['onRefusedDrop']
  /** The hint over a column the moving card may go to. */
  allowedHint?: (column: KanbanColumnDef, from: string) => string
  emptyLabel?: string
  className?: string
}

/**
 * Generic kanban board on the `kanban` primitive: drag or Space + arrows to move a card, Enter to open it.
 * Moves are requests (`onMoveRequest`); a refusal snaps the card back. Agents see it as „aria-label“
 * with `moveCard(card, column)` and `openCard(card)`.
 */
export function KanbanBoard<T>({
  'aria-label': label,
  columns,
  items,
  getId,
  getColumn,
  getLabel,
  renderCard,
  renderColumnHeader,
  onMoveRequest,
  onOpen,
  moveRefusal,
  onRefusedDrop,
  allowedHint,
  emptyLabel = 'Prázdný sloupec',
  className,
}: KanbanBoardProps<T>) {
  const cards = useMemo<KanbanCardDef[]>(
    () => items.map((item) => ({ id: getId(item), column: getColumn(item), label: getLabel(item) })),
    [items, getId, getColumn, getLabel],
  )
  const byId = useMemo(() => new Map(items.map((item) => [getId(item), item])), [items, getId])
  const handle = usePrimitive(kanban, { columns, cards, onMoveRequest, onOpen, moveRefusal, onRefusedDrop })
  const scroller = useRef<HTMLDivElement>(null)
  useViewportSticky(
    {
      subject: scroller,
      heads: (el) => Array.from(el.querySelectorAll<HTMLElement>('[data-kanban-head]')),
      // Every column stretches to the tallest, so one head's room is every head's.
      travel: (_el, [head]) => {
        const column = head.parentElement
        return column ? column.clientHeight - parseFloat(getComputedStyle(column).paddingBottom) - head.offsetHeight : 0
      },
    },
    [columns],
  )

  const root = usePart(
    handle,
    'root',
    {},
    {
      'aria-label': label,
      ref: scroller,
      className: scrollerClass,
      children: ({ lists, moving, settling }) => {
        const movingFrom = moving ? (cards.find((c) => c.id === moving)?.column ?? '') : ''
        return (
          <>
            <KanbanHelp>{HELP}</KanbanHelp>
            <SuppressTooltips on={moving !== null} />
            {/* Layout animation only around a move, and only in its columns: a filter change (100+/day) re-lays the board instantly. */}
            <MoveScope host={scroller} cards={cards} lists={lists} moving={moving} settling={settling}>
            {columns.map((column) => {
              const ids = lists[column.id] ?? []
              const columnItems = ids.map((id) => byId.get(id)).filter((x): x is T => x !== undefined)
              return (
                <KanbanColumn
                  key={column.id}
                  value={column.id}
                  label={column.label}
                  className={cn(
                    columnClass,
                    'transition-[background-color] duration-200 ease-(--ease-out)',
                    // The drop outline is an overlay above the sticky head (z-10), so it frames the head too.
                    'after:pointer-events-none after:absolute after:inset-0 after:z-20 after:rounded-lg after:outline-2 after:-outline-offset-2 after:outline-transparent after:transition-[outline-color] after:duration-200 after:ease-(--ease-out)',
                    'data-drop-allowed:not-data-drop-target:bg-brand-bg/50 data-drop-allowed:not-data-drop-target:after:outline-dashed data-drop-allowed:not-data-drop-target:after:outline-brand/50',
                    'data-drop-target:bg-brand-bg data-drop-target:after:outline-brand',
                    // The head is square so it stays square once it sticks mid-column (rounded, cards showed through its
                    // corners). At rest these canvas-coloured inverse corners, fixed to the column's top, round it off.
                    'before:pointer-events-none before:absolute before:inset-x-0 before:top-0 before:z-30 before:h-(--radius-lg)',
                    'before:bg-[radial-gradient(circle_at_100%_100%,transparent_calc(var(--radius-lg)-0.5px),var(--color-canvas)_var(--radius-lg)),radial-gradient(circle_at_0_100%,transparent_calc(var(--radius-lg)-0.5px),var(--color-canvas)_var(--radius-lg))]',
                    'before:bg-size-[var(--radius-lg)_var(--radius-lg)] before:bg-position-[left_top,right_top] before:bg-no-repeat',
                  )}
                >
                  {(state) => (
                    <>
                      {/* Stuck below the column's top, the head draws the target outline's top edge itself. It reaches only
                          4 px towards the first card (pb-1 -mb-1 + the column gap), so a hovered card lifting by 1 px and
                          its shadow aren't cut by it. */}
                      <div
                        data-kanban-head
                        className="relative z-10 -mx-1.5 -mt-1.5 -mb-1 bg-inherit px-1.5 pt-1.5 pb-1 transition-shadow duration-200 ease-(--ease-out) in-data-drop-target:shadow-[inset_0_2px_0_var(--color-brand)]"
                      >
                        {renderColumnHeader?.(column, { items: columnItems, state })}
                        <DropHint state={state} allowed={allowedHint?.(column, movingFrom) ?? 'Pusťte kartu sem'} />
                      </div>
                      <div className="relative flex flex-1 flex-col">
                        <KanbanList
                          value={column.id}
                          label={column.label}
                          className={cn(
                            '-m-1 flex min-h-24 flex-1 flex-col gap-2 p-1',
                            'transition-opacity duration-200 ease-(--ease-out) in-data-drop-refused:opacity-40',
                          )}
                        >
                          {columnItems.map((item) => {
                            const id = getId(item)
                            return (
                              <KanbanCard key={id} value={id} column={column.id} aria-label={getLabel(item)}>
                                {(cardState) => renderCard(item, cardState)}
                              </KanbanCard>
                            )
                          })}
                        </KanbanList>
                        {state.count === 0 && (
                          <div
                            aria-hidden
                            className="pointer-events-none absolute inset-x-0 top-0 grid h-24 place-items-center rounded-lg border border-dashed border-line-strong text-small text-muted in-data-drop-allowed:border-brand/50"
                          >
                            {emptyLabel}
                          </div>
                        )}
                      </div>
                    </>
                  )}
                </KanbanColumn>
              )
            })}
            </MoveScope>
          </>
        )
      },
    },
    'div',
  )

  return (
    <MotionConfig reducedMotion="user">
      <BoardFrame arrows className={className}>
        {root}
      </BoardFrame>
    </MotionConfig>
  )
}

/** CSS keyframes, not Motion's `x`: the shimmer plays while the board loads and must not stall on the main thread. */
function Shimmer({ className }: { className?: string }) {
  return (
    <div className={cn('relative overflow-hidden rounded-lg bg-surface/60', className)}>
      <span
        aria-hidden
        className="absolute inset-0 animate-shimmer bg-linear-to-r from-transparent via-surface to-transparent motion-reduce:hidden"
      />
    </div>
  )
}

const skeletonHeights = [['h-36', 'h-32', 'h-36'], ['h-32', 'h-36'], ['h-36'], ['h-32', 'h-36', 'h-32']]

/** Column shells with shimmering cards, the same width as the board, while it loads. */
export function KanbanSkeleton({ columns, label = 'Načítám nástěnku…', className }: { columns: KanbanColumnDef[]; label?: string; className?: string }) {
  return (
    <BoardFrame className={className}>
      <div role="status" className={scrollerClass}>
        <span className="sr-only">{label}</span>
        {columns.map((column, i) => (
          <div key={column.id} aria-hidden className={columnClass}>
            <div className="flex items-center gap-2 px-1 pt-0.5">
              <Shimmer className="size-6 rounded-sm" />
              <span className="truncate text-body font-semibold text-muted">{column.label}</span>
            </div>
            {skeletonHeights[i % skeletonHeights.length].map((h, j) => (
              <Shimmer key={j} className={h} />
            ))}
          </div>
        ))}
      </div>
    </BoardFrame>
  )
}
