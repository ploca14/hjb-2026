import { Toggle } from '@ui-sdk/react/toggle'
import { Tooltip } from '../../components/ui/Tooltip'
import { cn } from '../../lib/cn'
import { QUICK_FILTERS, useListFilters, useQuickCounts, useServerYear } from '../classic/columnFilters'
import type { SeriesListItem } from './queries'
import { useSetSeriesFilters } from './useSeriesFilters'

const pill = cn(
  'inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-full border border-line-strong bg-surface px-2.5 text-small text-ink select-none',
  'transition-[scale] duration-150 ease-out outline-none hover:border-muted active:scale-[0.97] motion-reduce:transition-none',
  'focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-ink',
  'data-pressed:border-ink data-pressed:bg-ink data-pressed:text-on-strong',
)

/**
 * Three counts of the series in the list (after the chip, machine, search and column filters): no contouring date,
 * no planning physicist, this year (server date). Each one filters the list when pressed, one at a time (?k=).
 */
export function QuickCounts({ items }: { items: SeriesListItem[] | undefined }) {
  const counts = useQuickCounts(items)
  const { quick } = useListFilters()
  const year = useServerYear()
  const set = useSetSeriesFilters()
  return (
    <div role="group" aria-label="Počty v seznamu" className="-mt-2 mb-4 flex flex-wrap items-center gap-2">
      <span className="text-small text-muted">V seznamu:</span>
      {QUICK_FILTERS.filter((f) => f.pill !== false).map((f) => {
        const label = f.label(year)
        const n = counts?.[f.value]
        return (
          <Tooltip
            key={f.value}
            type="description"
            content={f.hint}
            render={
              <Toggle
                aria-label={`${label}: ${n ?? '–'}`}
                pressed={quick === f.value}
                onPressedChange={(pressed) => set({ k: pressed ? f.value : undefined })}
                className={pill}
              />
            }
          >
            {label}
            <span className="font-semibold tabular-nums">{n ?? '–'}</span>
          </Tooltip>
        )
      })}
    </div>
  )
}
