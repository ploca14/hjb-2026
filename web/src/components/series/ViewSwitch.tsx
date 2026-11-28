import { useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { SegmentedControl, SegmentedControlItem } from '@ui-sdk/react/segmented-control'
import { Columns3, Table2 } from 'lucide-react'
import { startTransition, useState } from 'react'
import { $api } from '../../app/api'
import type { Me } from '../../app/auth'
import { preferenceFromView, SERIES_VIEWS, useSeriesView, type SeriesView } from '../../features/series/views'
import { cn } from '../../lib/cn'

const icons = { table: Table2, kanban: Columns3 } as const

/**
 * Tabulka | Kanban on Přehled sérií, at the right end of the toolbar right above the list it switches. Built to read as a two-way switch at a
 * glance: a caption („Zobrazení“), a bordered track, both options with icon and label, the chosen one a raised white
 * segment that slides under its label (a CSS transform, smooth while the new view renders), the other one with a hover
 * fill so it looks clickable. Fixed width, so nothing in the header moves.
 *
 * Writes ?v= (absent = table) and saves the choice as the user's default view (PUT /api/auth/me/preferences). The cached
 * user is updated first, so a URL without ?v= already follows the new choice.
 */
export function ViewSwitch({ className, caption = true }: { className?: string; current?: unknown; caption?: boolean }) {
  const navigate = useNavigate()
  const qc = useQueryClient()
  const view = useSeriesView()
  const save = $api.useMutation('put', '/api/auth/me/preferences', {
    onError: () => void qc.invalidateQueries({ queryKey: ['me'] }),
  })
  // The segment moves to a pick at once; the URL follows a frame later. A change from elsewhere (back button) wins.
  const [picked, setPicked] = useState<{ value: SeriesView; over: SeriesView } | null>(null)
  const shown = picked && picked.over === view ? picked.value : view
  const index = Math.max(0, SERIES_VIEWS.findIndex((v) => v.value === shown))

  const choose = (next: SeriesView) => {
    if (next === shown) return
    setPicked({ value: next, over: view })
    const preferredView = preferenceFromView(next)
    // The segment paints and starts sliding on the compositor first; only then does the new view's render take the main thread.
    requestAnimationFrame(() =>
      setTimeout(() =>
        startTransition(() => {
          qc.setQueryData<Me | null>(['me'], (me) => (me ? { ...me, preferredView } : me))
          void navigate({
            to: '/',
            search: (prev: Record<string, unknown>) => ({ ...prev, v: next === 'kanban' ? 'kanban' : undefined, p: undefined }) as never,
            replace: true,
          })
          save.mutate({ body: { preferredView } })
        }),
      ),
    )
  }

  return (
    <div className={cn('flex shrink-0 items-center gap-2', className)}>
      {caption && (
        <span aria-hidden className="text-small text-muted max-sm:hidden">
          Zobrazení
        </span>
      )}
      {/* agent-confirm-ok: saves only this person's preferred view */}
      <SegmentedControl
        aria-label="Zobrazení"
        value={shown}
        onValueChange={(v) => {
          if (v != null) choose(v as SeriesView)
        }}
        className={cn(
          // Concentric corners: segment radius = track radius − border − padding (10 − 1 − 3 = 6 px).
          'relative isolate grid h-9 w-[13.5rem] grid-cols-2 rounded-[10px] border border-line-strong bg-subtle p-[3px]',
          'outline-offset-2 outline-ink has-[:focus-visible]:outline-2',
        )}
      >
        {/* The chosen segment: under the labels, slid by a transform. */}
        <span
          aria-hidden
          className={cn(
            'pointer-events-none absolute inset-y-[3px] left-[3px] -z-10 w-[calc(50%-3px)] rounded-[6px] bg-surface',
            'shadow-[0_1px_3px_rgb(0_0_0/0.14)]',
            'transition-transform duration-[180ms] ease-(--ease-out) motion-reduce:transition-none',
          )}
          style={{ transform: `translateX(${index * 100}%)` }}
        />
        {SERIES_VIEWS.map(({ value, label }) => {
          const Icon = icons[value]
          return (
            <SegmentedControlItem
              key={value}
              value={value}
              data-no-press={value === shown ? '' : undefined}
              className={cn(
                'inline-flex items-center justify-center gap-1.5 rounded-[6px] px-3 text-small font-medium whitespace-nowrap outline-none select-none',
                'transition-colors duration-150 ease-(--ease-out) motion-reduce:transition-none',
                'data-checked:cursor-default data-checked:text-ink',
                'data-unchecked:cursor-pointer data-unchecked:text-ink-2 data-unchecked:hover:bg-surface/70 data-unchecked:hover:text-ink',
              )}
            >
              <Icon aria-hidden size={16} className="shrink-0" />
              {label}
            </SegmentedControlItem>
          )
        })}
      </SegmentedControl>
    </div>
  )
}
