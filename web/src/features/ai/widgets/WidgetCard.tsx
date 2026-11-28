import { useQuery } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import {
  Menu,
  MenuContent,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuItemIndicator,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuTrigger,
} from '@ui-sdk/react/menu'
import { Check, GripVertical, MoreHorizontal } from 'lucide-react'
import { useLayoutEffect, type MouseEvent } from 'react'
import { Button, buttonClass } from '../../../components/ui/Button'
import { cn } from '../../../lib/cn'
import { widgetApi, widgetQueryKey } from './api'
import { parseCardId, SIZES } from './layout'
import { useLiveSize } from './liveSize'
import { styleWidgetHtml } from './runtime'

export type CardActions = {
  onRemove: () => void
  onWidth: (w: number) => void
  onMove: (dir: -1 | 1) => void
  /** Only Gemini widgets: open the builder with the original request. */
  onEdit?: () => void
}

const itemClass = cn(
  'flex h-8 cursor-pointer items-center gap-2 rounded-sm pr-3 pl-2 text-small text-ink outline-none select-none',
  'data-highlighted:bg-subtle data-disabled:cursor-not-allowed data-disabled:text-muted',
)

/**
 * Widget HTML from the backend (already sanitized there), inside `.ai-widget`, where the UI SDK web components and
 * the Tailwind classes it uses get their CSS (before paint, so it doesn't flash unstyled once the compiler is loaded).
 * The only links a widget can hold are series details; they open in the router.
 */
export function WidgetHtml({ html, className }: { html: string; className?: string }) {
  const navigate = useNavigate()
  useLayoutEffect(() => {
    void styleWidgetHtml(html)
  }, [html])
  const onClick = (e: MouseEvent<HTMLDivElement>) => {
    const a = (e.target as HTMLElement).closest('a[href^="/series/"]')
    if (!a || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return
    e.preventDefault()
    const id = a.getAttribute('href')!.slice('/series/'.length)
    void navigate({ to: '/series/$id', params: { id } })
  }
  // The links and the tabs' buttons are the interactive parts; the wrapper only routes link clicks.
  return <div className={cn('ai-widget text-small text-ink', className)} onClick={onClick} dangerouslySetInnerHTML={{ __html: html }} />
}

function WidgetBody({ cardId }: { cardId: string }) {
  const parsed = parseCardId(cardId)
  const q = useQuery({
    queryKey: widgetQueryKey(cardId),
    queryFn: () =>
      !parsed
        ? Promise.reject(new Error('Neznámá karta.'))
        : parsed.kind === 'builtin'
          ? widgetApi.renderBuiltin(parsed.key)
          : widgetApi.render(parsed.id),
    staleTime: 60_000,
  })

  if (q.isPending)
    return (
      <div
        role="status"
        aria-label="Načítám widget"
        className="h-full min-h-16 animate-pulse rounded-md bg-subtle motion-reduce:animate-none"
      />
    )
  const error = q.error ? (q.error as Error).message : q.data?.error
  if (error || q.data?.html == null)
    return (
      <div role="alert" className="flex flex-col items-start gap-2 rounded-md bg-warn-bg px-3 py-2.5 text-small text-ink">
        <span>Widget teď nejde zobrazit. {error}</span>
        <Button size="sm" variant="secondary" onClick={() => q.refetch()}>
          Zkusit znovu
        </Button>
      </div>
    )
  return <WidgetHtml html={q.data.html} />
}

/** A card's size in grid cells, and how many columns the grid has at the current width. */
export type CardSize = { w: number; h: number; cols: number }

/**
 * One card of the dashboard. Only in edit mode: the header is the drag handle, the corner and the right and bottom edges resize, the size shows in
 * grid cells and the menu moves and resizes by keyboard.
 */
export function WidgetCard({
  cardId,
  title,
  explanation,
  size,
  editMode,
  actions,
}: {
  cardId: string
  title: string
  explanation: string
  size: CardSize
  editMode: boolean
  actions: CardActions
}) {
  // While this card is being resized, the badge shows the size under the pointer.
  const live = useLiveSize(cardId)
  const badge = live ?? size
  return (
    <section
      aria-label={title}
      className={cn(
        'ai-card flex h-full min-w-0 flex-col rounded-lg border bg-surface shadow-card',
        editMode ? 'cursor-grab border-line-strong select-none active:cursor-grabbing' : 'border-line',
      )}
      // In edit mode the whole card is a handle; a click on a patient inside must not open the series after a drag.
      onClickCapture={
        editMode
          ? (e) => {
              if ((e.target as HTMLElement).closest('.ai-card-nodrag')) return
              e.preventDefault()
              e.stopPropagation()
            }
          : undefined
      }
    >
      <header className="flex items-start gap-2 px-5 pt-4 pb-3">
        {editMode && <GripVertical aria-hidden size={16} className="mt-0.5 -ml-2 shrink-0 text-muted" />}
        <div className="min-w-0 flex-1">
          <h2 className="m-0 truncate text-h3 font-semibold text-ink">{title}</h2>
          {explanation && (
            <p className="m-0 mt-0.5 truncate text-small text-muted" title={explanation}>
              {explanation}
            </p>
          )}
        </div>
        {editMode && (
          <span
            title={`Šířka ${badge.w} z ${size.cols} sloupců, výška ${badge.h} ${badge.h < 5 ? 'řádky' : 'řádků'}`}
            className="mt-0.5 shrink-0 rounded-sm bg-subtle px-1.5 py-0.5 text-caption font-medium text-ink-2 tabular-nums"
          >
            {badge.w} × {badge.h}
          </span>
        )}
        <Menu>
          <MenuTrigger
            aria-label={`Možnosti: ${title}`}
            className={cn(buttonClass({ variant: 'ghost', size: 'sm' }), 'ai-card-nodrag -mt-1 -mr-2 w-8 px-0')}
          >
            <MoreHorizontal aria-hidden size={16} />
          </MenuTrigger>
          <MenuContent
            sideOffset={4}
            align="end"
            className={cn(
              'ai-card-nodrag m-0 min-w-52 rounded-md border border-line bg-surface p-1 text-ink shadow-pop',
              'origin-(--transform-origin) transition-[opacity,scale] duration-150 ease-out',
              'data-starting-style:scale-95 data-starting-style:opacity-0 data-ending-style:scale-95 data-ending-style:opacity-0 data-ending-style:duration-100',
              'motion-reduce:transition-opacity',
            )}
          >
            {actions.onEdit && (
              <MenuItem value="edit" onSelect={actions.onEdit} className={cn(itemClass, 'pl-8')}>
                Upravit zadání
              </MenuItem>
            )}
            {editMode && (
              <>
                <MenuItem value="up" onSelect={() => actions.onMove(-1)} className={cn(itemClass, 'pl-8')}>
                  Posunout dopředu
                </MenuItem>
                <MenuItem value="down" onSelect={() => actions.onMove(1)} className={cn(itemClass, 'pl-8')}>
                  Posunout dozadu
                </MenuItem>
                <MenuSeparator className="mx-1 my-1 h-px bg-line" />
                <MenuGroup>
                  <MenuGroupLabel className="px-2 pt-1.5 pb-1 text-label font-semibold text-muted uppercase">Šířka</MenuGroupLabel>
                  <MenuRadioGroup value={String(size.w)} onValueChange={(v) => actions.onWidth(Number(v))}>
                    {SIZES.map((s) => (
                      <MenuRadioItem key={s.w} value={String(s.w)} className={itemClass}>
                        <MenuItemIndicator
                          keepMounted
                          className="inline-flex size-4 shrink-0 items-center justify-center data-unchecked:invisible"
                        >
                          <Check aria-hidden size={14} />
                        </MenuItemIndicator>
                        {s.label}
                      </MenuRadioItem>
                    ))}
                  </MenuRadioGroup>
                </MenuGroup>
                <MenuSeparator className="mx-1 my-1 h-px bg-line" />
              </>
            )}
            <MenuItem value="remove" onSelect={actions.onRemove} className={cn(itemClass, 'pl-8')}>
              Odebrat z nástěnky
            </MenuItem>
          </MenuContent>
        </Menu>
      </header>
      <div className="min-h-0 flex-1 overflow-auto px-5 pb-5">
        <WidgetBody cardId={cardId} />
      </div>
    </section>
  )
}
