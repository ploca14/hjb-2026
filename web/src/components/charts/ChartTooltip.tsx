import type { ReactNode } from 'react'
import { cn } from '../../lib/cn'

export type SwatchKind = 'square' | 'line' | 'dash' | 'outline' | 'none'

/** The key in front of a legend or tooltip row: a filled square (bars, cells), a line or a dashed line (lines). */
export function Swatch({ kind, color, className }: { kind: SwatchKind; color?: string; className?: string }) {
  if (kind === 'none') return <span aria-hidden className={cn('inline-block w-3 shrink-0', className)} />
  if (kind === 'line' || kind === 'dash')
    return (
      <svg aria-hidden width="14" height="8" viewBox="0 0 14 8" className={cn('shrink-0', className)}>
        <line
          x1="1"
          y1="4"
          x2="13"
          y2="4"
          stroke={color ?? 'currentColor'}
          strokeWidth="2"
          strokeLinecap="round"
          strokeDasharray={kind === 'dash' ? '2 3' : undefined}
        />
      </svg>
    )
  return (
    <span
      aria-hidden
      className={cn('inline-block size-2.5 shrink-0 rounded-[3px]', kind === 'outline' && 'border-[1.5px] border-dashed bg-transparent', className)}
      style={kind === 'outline' ? { borderColor: color } : { background: color }}
    />
  )
}

export type LegendEntry = { kind: SwatchKind; label: string; color?: string; className?: string }

/** Small legend row above a chart (Figma LegendItem): key + label in text ink, never in the series colour. */
export function ChartLegend({ items, className }: { items: LegendEntry[]; className?: string }) {
  return (
    <ul className={cn('m-0 flex list-none flex-wrap items-center gap-x-4 gap-y-1 p-0 text-caption text-ink-2', className)}>
      {items.map((it) => (
        <li key={it.label} className="inline-flex items-center gap-1.5">
          <Swatch kind={it.kind} color={it.color} className={it.className} />
          {it.label}
        </li>
      ))}
    </ul>
  )
}

export type TooltipRow = { kind: SwatchKind; color?: string; label: string; value: string; unit?: string; strong?: boolean }

export type ChartTooltipProps = {
  /** Anchor in the container's pixels; the card sits beside it and flips to the other side past the middle. */
  x: number
  y: number
  containerWidth: number
  open: boolean
  title: ReactNode
  rows: TooltipRow[]
  footer?: ReactNode
}

/**
 * White card that follows the pointer inside a chart (Figma ChartTooltip). It moves with no animation, so it never
 * trails the crosshair; only its appearance fades (80 ms opacity, nothing under reduced motion). Values lead, labels
 * follow; numbers are tabular so the column lines up.
 */
export function ChartTooltip({ x, y, containerWidth, open, title, rows, footer }: ChartTooltipProps) {
  const flip = x > containerWidth / 2
  return (
    <div
      aria-hidden
      className={cn(
        'pointer-events-none absolute top-0 left-0 z-20 w-max max-w-64 rounded-md border border-line bg-surface px-3 py-2.5 shadow-pop',
        'transition-opacity duration-[80ms] ease-out motion-reduce:transition-none',
        open ? 'opacity-100' : 'opacity-0',
      )}
      style={{ transform: `translate(${Math.round(x)}px, ${Math.round(y)}px) translate(${flip ? 'calc(-100% - 14px)' : '14px'}, -50%)` }}
    >
      <p className="m-0 border-b border-line pb-2 text-small font-semibold text-ink">{title}</p>
      <dl className="m-0 mt-2 grid grid-cols-[auto_1fr_auto] items-center gap-x-2 gap-y-1.5">
        {rows.map((r) => (
          <div key={r.label} className="contents">
            <dt className="contents">
              <Swatch kind={r.kind} color={r.color} />
              <span className="text-small text-ink-2">{r.label}</span>
            </dt>
            <dd className="m-0 pl-3 text-right text-small whitespace-nowrap tabular-nums">
              <span className={cn('text-ink', r.strong !== false && 'font-semibold')}>{r.value}</span>
              {r.unit ? <span className="ml-1 text-caption text-muted">{r.unit}</span> : null}
            </dd>
          </div>
        ))}
      </dl>
      {footer ? <p className="m-0 mt-2 text-caption text-muted">{footer}</p> : null}
    </div>
  )
}
