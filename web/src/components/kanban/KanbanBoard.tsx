import { useEffect, useId, useMemo, useRef, type ReactNode } from 'react'
import { LayoutGroup, MotionConfig, motion, useAnimate, useReducedMotion } from 'motion/react'
import { usePart, usePrimitive, type PartProps } from '@ui-sdk/react/primitive'
import { cn } from '../../lib/cn'
import { kanban, type KanbanCardDef, type KanbanColumnDef, type KanbanOptions } from './kanban'

export type { KanbanColumnDef, KanbanMoveDetails, KanbanMoveResult, KanbanOpenDetails } from './kanban'

export type KanbanCardState = { moving: boolean; dragging: boolean; pending: boolean }
export type KanbanColumnState = { count: number; dropTarget: boolean }

const HELP =
  'Mezerníkem kartu zvednete, šipkami vlevo a vpravo vyberete sloupec, mezerníkem nebo Enterem ji položíte, Escape přesun zruší. Enter otevře detail.'

const reflow = { type: 'spring', stiffness: 520, damping: 42, mass: 0.9 } as const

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

export function KanbanCard({
  value,
  children,
  className,
  ...props
}: { value: string; children: (state: KanbanCardState) => ReactNode } & Omit<PartProps<'div', KanbanCardState>, 'children'>) {
  return usePart(
    kanban,
    'card',
    { value },
    {
      ...props,
      className: cn(
        'relative cursor-grab rounded-lg outline-none select-none active:cursor-grabbing md:touch-none',
        'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink',
        'data-dragging:outline-2 data-dragging:outline-offset-0 data-dragging:outline-line-strong data-dragging:outline-dashed',
        typeof className === 'string' ? className : undefined,
      ),
      render: <motion.div layout="position" layoutId={`kanban-card-${value}`} transition={reflow} />,
      children: (state: KanbanCardState) => <CardSurface state={state}>{children(state)}</CardSurface>,
    },
    'div',
  )
}

/** Lift while moving, settle with a spring on drop. The drag preview is a static copy, so it's styled from its attribute. */
function CardSurface({ state, children }: { state: KanbanCardState; children: ReactNode }) {
  const [scope, animate] = useAnimate<HTMLDivElement>()
  const reduce = useReducedMotion()
  const wasMoving = useRef(false)
  const lifted = state.moving || state.dragging
  useEffect(() => {
    if (wasMoving.current && !lifted && !reduce && scope.current)
      animate(scope.current, { scale: [1.02, 1], rotate: [1, 0] }, { type: 'spring', stiffness: 600, damping: 26 })
    wasMoving.current = lifted
  }, [lifted, reduce, animate, scope])
  return (
    <div
      ref={scope}
      className={cn(
        'rounded-lg transition-[scale,rotate,box-shadow,opacity] duration-200 ease-out motion-reduce:transition-none',
        '[[data-moving]_&]:scale-[1.02] [[data-moving]_&]:rotate-1 [[data-moving]_&]:shadow-pop',
        '[[data-dragging]_&]:opacity-0',
        '[[data-drag-preview]_&]:scale-[1.02]! [[data-drag-preview]_&]:rotate-1! [[data-drag-preview]_&]:opacity-100! [[data-drag-preview]_&]:shadow-pop!',
        '[[data-pending]_&]:animate-pulse [[data-pending]_&]:opacity-70 motion-reduce:[[data-pending]_&]:animate-none',
      )}
    >
      {children}
    </div>
  )
}

function KanbanHelp({ children }: { children: string }) {
  return usePart(kanban, 'help', {}, { children }, 'div')
}

export type KanbanBoardProps<T> = {
  'aria-label': string
  columns: KanbanColumnDef[]
  items: T[]
  getId: (item: T) => string
  getColumn: (item: T) => string
  getLabel: (item: T) => string
  renderCard: (item: T, state: KanbanCardState) => ReactNode
  /** `collapsed` is true for an empty column drawn as a narrow strip (see `collapseEmpty`). */
  renderColumnHeader?: (column: KanbanColumnDef, info: { items: T[]; state: KanbanColumnState; collapsed: boolean }) => ReactNode
  onMoveRequest?: KanbanOptions['onMoveRequest']
  onOpen?: KanbanOptions['onOpen']
  /** Empty columns shrink to a narrow strip that still takes drops, so full columns get the width. */
  collapseEmpty?: boolean
  className?: string
  columnClassName?: string
  listClassName?: string
}

/**
 * Generic kanban board on the `kanban` primitive: drag or Space + arrows to move a card,
 * Enter to open it. Moves are requests (`onMoveRequest`); a refusal snaps the card back.
 * Agents see it as „aria-label“ with `moveCard(card, column)` and `openCard(card)`.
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
  collapseEmpty = false,
  className,
  columnClassName,
  listClassName,
}: KanbanBoardProps<T>) {
  const groupId = useId()
  const cards = useMemo<KanbanCardDef[]>(
    () => items.map((item) => ({ id: getId(item), column: getColumn(item), label: getLabel(item) })),
    [items, getId, getColumn, getLabel],
  )
  const byId = useMemo(() => new Map(items.map((item) => [getId(item), item])), [items, getId])
  const handle = usePrimitive(kanban, { columns, cards, onMoveRequest, onOpen })

  const root = usePart(
    handle,
    'root',
    {},
    {
      'aria-label': label,
      className: cn('flex gap-2 overflow-x-auto pb-2', className),
      children: ({ lists }) => (
        <>
          <KanbanHelp>{HELP}</KanbanHelp>
          {columns.map((column) => {
            const ids = lists[column.id] ?? []
            const columnItems = ids.map((id) => byId.get(id)).filter((x): x is T => x !== undefined)
            return (
              <KanbanColumn
                key={column.id}
                value={column.id}
                label={column.label}
                className={(state) =>
                  cn(
                    'flex max-h-full flex-col gap-2 rounded-lg bg-lane p-1.5 transition-shadow duration-150 ease-out',
                    'data-drop-target:ring-2 data-drop-target:ring-line-strong data-drop-target:ring-inset',
                    collapseEmpty && state.count === 0 ? 'w-11 flex-none' : 'min-w-44 flex-1 basis-0',
                    columnClassName,
                  )
                }
              >
                {(state) => {
                  const collapsed = collapseEmpty && state.count === 0
                  return (
                    <>
                      {renderColumnHeader?.(column, { items: columnItems, state, collapsed })}
                      <KanbanList
                        value={column.id}
                        label={column.label}
                        className={cn('flex min-h-24 flex-col gap-2', collapsed && 'flex-1', listClassName)}
                      >
                        {columnItems.map((item) => {
                          const id = getId(item)
                          return (
                            <KanbanCard key={id} value={id} aria-label={getLabel(item)}>
                              {(cardState) => renderCard(item, cardState)}
                            </KanbanCard>
                          )
                        })}
                      </KanbanList>
                    </>
                  )
                }}
              </KanbanColumn>
            )
          })}
        </>
      ),
    },
    'div',
  )

  return (
    <MotionConfig reducedMotion="user">
      <LayoutGroup id={groupId}>{root}</LayoutGroup>
    </MotionConfig>
  )
}
