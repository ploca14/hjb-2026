import { cn } from '../../lib/cn'

export type Bar = { id: string; label: string; value: number; /** „Nezadáno“: grey bar, kept last. */ unset?: boolean }

/**
 * A horizontal bar chart in plain HTML: one row per item, the label on the left, the bar, the number at its end. One
 * series, so no legend; the caption names it. Screen readers get a list of „label: number“ (the bars are decorative).
 * Bars scale to the largest named item; „Nezadáno“ is grey and capped at full width.
 */
export function BarChart({
  title,
  unit,
  bars,
  className,
}: {
  title: string
  /** Spoken after the number, e.g. (n) => `${n} kurzů`. */
  unit: (n: number) => string
  bars: Bar[]
  className?: string
}) {
  const max = Math.max(1, ...bars.filter((b) => !b.unset).map((b) => b.value))
  return (
    <figure className={cn('m-0 rounded-lg border border-line bg-surface p-4 shadow-card', className)}>
      <figcaption className="mb-3 text-small font-semibold text-ink">{title}</figcaption>
      <ul
        className="m-0 grid list-none grid-cols-[minmax(4rem,auto)_1fr] items-center gap-x-3 gap-y-1.5 p-0"
      >
        {bars.map((b) => (
          <li key={b.id} className="col-span-2 grid grid-cols-subgrid items-center">
            <span className={cn('max-w-48 truncate text-small', b.unset ? 'text-muted italic' : 'text-ink')}>{b.label}</span>
            <span className="flex min-w-0 items-center gap-2">
              <span aria-hidden className="block h-3 min-w-0 flex-1">
                <span
                  className={cn(
                    'block h-full rounded-r-[4px] transition-[width] duration-300 ease-out motion-reduce:transition-none',
                    b.unset ? 'bg-line-strong' : 'bg-info',
                  )}
                  style={{ width: b.value ? `max(2px, ${Math.min(1, b.value / max) * 100}%)` : 0 }}
                />
              </span>
              <span className="w-8 shrink-0 text-right text-small tabular-nums text-ink-2">
                <span aria-hidden>{b.value.toLocaleString('cs-CZ')}</span>
                <span className="sr-only">{unit(b.value)}</span>
              </span>
            </span>
          </li>
        ))}
      </ul>
    </figure>
  )
}
