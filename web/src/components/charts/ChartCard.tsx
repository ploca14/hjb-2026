import type { ReactNode } from 'react'
import { cn } from '../../lib/cn'
import { InfoHint } from '../ui/InfoHint'
import { ChartLegend, type LegendEntry } from './ChartTooltip'

export type ChartCardProps = {
  title: ReactNode
  /** One line under the title: what is plotted and how to read it. */
  subtitle?: ReactNode
  /** The „?“ explanation next to the title. */
  hint: ReactNode
  hintLabel: string
  legend?: LegendEntry[]
  /** Right side of the header (a scale legend, a small switch). */
  aside?: ReactNode
  /** Holds the previous render at reduced opacity while new data loads, so nothing jumps. */
  stale?: boolean
  className?: string
  children: ReactNode
}

/** Card frame shared by every chart: title + „?“, a one-line subtitle, a legend row, then the plot. */
export function ChartCard({ title, subtitle, hint, hintLabel, legend, aside, stale, className, children }: ChartCardProps) {
  return (
    <section className={cn('flex min-w-0 flex-col rounded-lg border border-line bg-surface p-5 shadow-card', className)}>
      <header className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="min-w-0">
          <h2 className="m-0 flex items-center gap-1.5 text-h3 font-semibold text-ink">
            {title}
            <InfoHint label={hintLabel} wide>
              {hint}
            </InfoHint>
          </h2>
          {subtitle ? <p className="m-0 mt-0.5 text-small text-muted">{subtitle}</p> : null}
        </div>
        {aside}
      </header>
      {legend && legend.length > 0 ? <ChartLegend items={legend} className="mt-3" /> : null}
      <div className={cn('mt-3 min-w-0 flex-1 transition-opacity duration-150 ease-out motion-reduce:transition-none', stale && 'opacity-60')}>
        {children}
      </div>
    </section>
  )
}
