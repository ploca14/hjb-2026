import { Button as UiButton } from '@ui-sdk/react/button'
import { useState } from 'react'
import { ChartTooltip, Swatch, type TooltipRow } from '../../components/charts/ChartTooltip'
import { useElementWidth } from '../../components/charts/useElementWidth'
import { cn } from '../../lib/cn'
import { dayLong, dayShort, isActive, isWeekend, num, unitShort, valueOf, type DayData, type Metric } from './data'

/** Four steps of the info blue (Figma HeatCell), lightest to darkest; zero is a neutral grey, not a step. */
export const HEAT_STEPS = [
  'color-mix(in oklab, var(--color-info) 14%, var(--color-surface))',
  'color-mix(in oklab, var(--color-info) 32%, var(--color-surface))',
  'color-mix(in oklab, var(--color-info) 58%, var(--color-surface))',
  'var(--color-info)',
]

/** Quartile bounds of the non-zero values, deduplicated: small counts (0–3 children) get fewer steps. */
export function heatScale(values: number[]) {
  const sorted = values.filter((v) => v > 0).sort((a, b) => a - b)
  if (!sorted.length) return { bounds: [] as number[], step: () => -1 }
  const q = (p: number) => sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))]
  const bounds = [...new Set([q(0.25), q(0.5), q(0.75)])].filter((b) => b > sorted[0])
  const steps = bounds.length + 1
  // Whole counts read better as closed ranges: 45–50, not 45–51 that also seems to hold 51.
  const whole = sorted.every(Number.isInteger)
  const upTo = (hi: number) => (whole ? hi - 1 : hi)
  const span = (lo: number, hi: number) => (whole && lo === hi - 1 ? num(lo) : `${num(lo)}–${num(upTo(hi))}`)
  // Spread the used steps over the full ramp, so two steps are light and dark, not the two lightest.
  const tone = (k: number) => (steps === 1 ? 3 : Math.round((k * 3) / (steps - 1)))
  return {
    bounds,
    step: (v: number) => {
      if (!(v > 0)) return -1
      let k = 0
      while (k < bounds.length && v >= bounds[k]) k++
      return tone(k)
    },
    ranges: () =>
      Array.from({ length: steps }, (_, k) => {
        const lo = k === 0 ? null : bounds[k - 1]
        const hi = k === bounds.length ? null : bounds[k]
        return { tone: tone(k), label: lo == null && hi != null ? (whole ? `≤ ${num(upTo(hi))}` : `< ${num(hi)}`) : hi == null && lo != null ? `≥ ${num(lo)}` : lo == null ? '> 0' : span(lo, hi!) }
      }),
  }
}

export type HeatmapProps = {
  machines: string[]
  week: DayData[]
  metric: Metric
  selectedDay: string
  focus: string | null
  onPick: (day: string, machine: string) => void
}

type Hover = { x: number; y: number; title: string; rows: TooltipRow[]; footer?: string }

/**
 * Machine × day of the selected week. Every cell is a button: it selects that day and that machine. A day nobody
 * irradiated on is one dashed „Bez dat“ column (an empty weekend is a narrow grey strip); a machine that did not
 * run while others did shows „–“, which is different from a real zero (no children that day).
 */
export function MachineHeatmap({ machines, week, metric, selectedDay, focus, onPick }: HeatmapProps) {
  const { ref, width } = useElementWidth<HTMLDivElement>()
  const [hover, setHover] = useState<Hover | null>(null)
  const unit = unitShort(metric)
  const values = week.flatMap((d) => machines.map((m) => d.cells.get(m)).filter(isActive).map((c) => valueOf(c, metric.code)))
  const scale = heatScale(values)
  const narrow = (d: DayData) => d.empty && isWeekend(d.day) && d.day !== selectedDay
  const cols = ['4.5rem', ...week.map((d) => (narrow(d) ? '1.75rem' : 'minmax(3.5rem,1fr)')), '5.5rem'].join(' ')
  const activeDays = week.filter((d) => !d.empty)
  const rowTotal = (m: string) => activeDays.reduce((a, d) => a + valueOf(d.cells.get(m), metric.code), 0)
  const dayTotal = (d: DayData) => machines.reduce((a, m) => a + (isActive(d.cells.get(m)) ? valueOf(d.cells.get(m), metric.code) : 0), 0)
  const selIndex = week.findIndex((d) => d.day === selectedDay)

  const show = (el: HTMLElement, d: DayData, m: string) => {
    const box = ref.current?.getBoundingClientRect()
    const r = el.getBoundingClientRect()
    if (!box) return
    const cell = d.cells.get(m)
    const v = valueOf(cell, metric.code)
    const avg = (() => {
      const act = machines.map((x) => d.cells.get(x)).filter(isActive)
      return act.length ? act.reduce((a, c) => a + valueOf(c, metric.code), 0) / act.length : 0
    })()
    const rows: TooltipRow[] = isActive(cell)
      ? [
          { kind: 'square', color: scale.step(v) >= 0 ? HEAT_STEPS[scale.step(v)] : 'var(--color-subtle)', label: m, value: num(v), unit },
          { kind: 'dash', color: 'var(--color-muted)', label: 'Průměr přístrojů', value: num(avg), unit, strong: false },
          { kind: 'none', label: 'Rozdíl', value: `${v - avg > 0 ? '+' : v - avg < 0 ? '−' : ''}${num(Math.abs(v - avg))}`, unit, strong: false },
        ]
      : [{ kind: 'none', label: m, value: 'bez provozu', strong: false }]
    setHover({
      x: r.left - box.left + r.width / 2 + (r.left - box.left > box.width / 2 ? -r.width / 2 : r.width / 2),
      y: r.top - box.top + r.height / 2,
      title: `${dayLong(d.day)} · ${m}`,
      rows,
      footer: 'Klik vybere den a přístroj',
    })
  }

  return (
    <div ref={ref} className="relative min-w-0" onPointerLeave={() => setHover(null)}>
      <div className="-m-1 overflow-x-auto p-1">
        <div role="group" aria-label={`${metric.displayName} podle přístroje a dne`} className="relative grid min-w-[40rem] gap-x-1.5 gap-y-1.5" style={{ gridTemplateColumns: cols }}>
          {/* selected day: a soft brand column behind header, cells and total */}
          {selIndex >= 0 && (
            <div aria-hidden className="pointer-events-none -mx-[3px] rounded-md bg-brand-bg" style={{ gridColumn: selIndex + 2, gridRow: `1 / span ${machines.length + 2}` }} />
          )}

          <div className="contents">
            <span className="row-start-1 self-end pb-1 text-label font-medium text-muted uppercase" style={{ gridColumn: 1 }}>
              Přístroj
            </span>
            {week.map((d, i) => (
              <span
                key={d.day}
               
                className={cn(
                  'row-start-1 self-end truncate pt-1.5 pb-1 text-center text-caption tabular-nums',
                  d.day === selectedDay ? 'font-semibold text-ink' : 'text-muted',
                )}
                style={{ gridColumn: i + 2 }}
              >
                {narrow(d) ? dayShort(d.day).split(' ')[0] : dayShort(d.day)}
              </span>
            ))}
            <span className="row-start-1 self-end pb-1 text-right text-label font-medium text-muted uppercase" style={{ gridColumn: week.length + 2 }}>
              Za týden
            </span>
          </div>

          {machines.map((m, r) => (
            <div key={m} className="contents">
              {focus === m && (
                <div aria-hidden className="pointer-events-none -mx-1 rounded-md bg-subtle" style={{ gridColumn: '1 / -1', gridRow: r + 2 }} />
              )}
              <span className={cn('relative flex items-center gap-1.5 text-small', focus === m ? 'font-semibold text-ink' : 'text-ink-2')} style={{ gridColumn: 1, gridRow: r + 2 }}>
                {m}
              </span>
              {week.map((d, i) => {
                if (d.empty) return null
                const cell = d.cells.get(m)
                const active = isActive(cell)
                const v = valueOf(cell, metric.code)
                const step = active ? scale.step(v) : -1
                const selected = d.day === selectedDay && focus === m
                return (
                  <UiButton
                    key={d.day}
                   
                    aria-label={`${m}, ${dayShort(d.day)}: ${active ? `${num(v)} ${unit}` : 'bez provozu'}`}
                    aria-pressed={selected}
                    data-no-press=""
                    onClick={() => onPick(d.day, m)}
                    onPointerEnter={(e) => show(e.currentTarget, d, m)}
                    onFocus={(e) => show(e.currentTarget, d, m)}
                    onBlur={() => setHover(null)}
                    className={cn(
                      'relative h-9 min-w-0 cursor-pointer rounded-sm text-small tabular-nums outline-none',
                      'hover:ring-1 hover:ring-ink/40 focus-visible:ring-2 focus-visible:ring-ink',
                      !active && 'bg-subtle/60 text-muted',
                      active && step < 0 && 'bg-subtle text-muted',
                      step === 3 ? 'font-semibold text-on-strong' : 'text-ink',
                      selected && 'ring-2 ring-ink hover:ring-2 hover:ring-ink',
                    )}
                    style={{ gridColumn: i + 2, gridRow: r + 2, background: step >= 0 ? HEAT_STEPS[step] : undefined }}
                  >
                    {active ? num(v) : '–'}
                  </UiButton>
                )
              })}
              <span className={cn('relative flex items-center justify-end text-body tabular-nums', focus === m ? 'font-semibold' : 'text-ink')} style={{ gridColumn: week.length + 2, gridRow: r + 2 }}>
                {num(rowTotal(m))}
              </span>
            </div>
          ))}

          {/* days without any activity: one block over all machine rows */}
          {week.map((d, i) =>
            d.empty ? (
              <div
                key={d.day}
               
                aria-label={`${dayShort(d.day)}: bez dat`}
                className={cn(
                  'relative flex items-center justify-center rounded-sm text-center text-caption text-muted',
                  narrow(d) ? 'bg-subtle' : 'border border-dashed border-line-strong px-2',
                )}
                style={{ gridColumn: i + 2, gridRow: `2 / span ${machines.length}` }}
              >
                {narrow(d) ? null : (
                  <span>
                    Bez dat
                    <br />
                    žádný přístroj neozařoval
                  </span>
                )}
              </div>
            ) : null,
          )}

          <div className="contents">
            <span className="relative border-t border-line pt-2 text-small font-semibold" style={{ gridColumn: 1, gridRow: machines.length + 2 }}>
              Celkem
            </span>
            {week.map((d, i) => (
              <span
                key={d.day}
               
                className={cn('relative border-t border-line pt-2 text-center text-small tabular-nums', d.day === selectedDay ? 'font-semibold' : 'text-ink-2')}
                style={{ gridColumn: i + 2, gridRow: machines.length + 2 }}
              >
                {d.empty ? '' : num(dayTotal(d))}
              </span>
            ))}
            <span className="relative border-t border-line pt-2 text-right text-small font-semibold tabular-nums" style={{ gridColumn: week.length + 2, gridRow: machines.length + 2 }}>
              {num(machines.reduce((a, m) => a + rowTotal(m), 0))}
            </span>
          </div>
        </div>
      </div>

      {hover && <ChartTooltip open x={hover.x} y={hover.y} containerWidth={width} title={hover.title} rows={hover.rows} footer={hover.footer} />}
    </div>
  )
}

/** „Méně [<38][38–41][42–45][≥46] Více · – Bez provozu · ⬚ Bez dat“ */
export function HeatLegend({ values }: { values: number[] }) {
  const scale = heatScale(values)
  const ranges = scale.ranges?.() ?? []
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-caption text-ink-2">
      {ranges.length > 0 && (
        <span className="inline-flex items-center gap-1">
          <span className="mr-1 text-muted">Méně</span>
          {ranges.map((r) => (
            <span
              key={r.label}
              className={cn('rounded-sm px-2 py-0.5 tabular-nums', r.tone === 3 ? 'font-medium text-on-strong' : 'text-ink')}
              style={{ background: HEAT_STEPS[r.tone] }}
            >
              {r.label}
            </span>
          ))}
          <span className="ml-1 text-muted">Více</span>
        </span>
      )}
      <span className="inline-flex items-center gap-1.5">
        <span aria-hidden className="grid h-4 w-5 place-items-center rounded-[3px] bg-subtle text-muted">–</span>
        Bez provozu
      </span>
      <span className="inline-flex items-center gap-1.5">
        <Swatch kind="outline" color="var(--color-line-strong)" />
        Bez dat
      </span>
    </div>
  )
}
