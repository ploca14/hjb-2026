import { Button as UiButton } from '@ui-sdk/react/button'
import { useState } from 'react'
import { ChartTooltip, Swatch, type TooltipRow } from '../../components/charts/ChartTooltip'
import { useElementWidth } from '../../components/charts/useElementWidth'
import { cn } from '../../lib/cn'
import {
  dayLong,
  dayShort,
  formatOperating,
  isActive,
  metricLong,
  num,
  offsetCaption,
  operatingTime,
  signed,
  unitShort,
  valueOf,
  type Cell,
  type DayData,
  type Metric,
  type WindowDay,
} from './data'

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
  /** The five days Datum −2 … Datum +2, from `workdayWindow`. */
  days: WindowDay[]
  metric: Metric
  focus: string | null
  onPick: (day: string, machine: string) => void
}

type Hover = { x: number; y: number; title: string; rows: TooltipRow[]; footer?: string }

/** Under the count: the machine's operating time, or the patient count when the indicator already is the time. */
function subline(cell: Cell | undefined, metric: Metric) {
  if (!cell) return null
  if (metric.code === 'operatingHours') return `${num(cell.treatedPatients)} pac.`
  const t = operatingTime(cell)
  return t ? formatOperating(t) : null
}

/**
 * The assignment's table „Provoz ozařovacích přístrojů“: machines × Datum −2 … Datum +2 around the selected day,
 * which sits in the middle on a soft brand column. Each cell is a button with the count of the chosen indicator and,
 * under it, the operating time; it selects that day and machine. A day without any activity is one dashed
 * „Bez dat“ block; a machine that did not run while others did shows „–“ (not the same as a real zero).
 */
export function MachineHeatmap({ machines, days, metric, focus, onPick }: HeatmapProps) {
  const { ref, width } = useElementWidth<HTMLDivElement>()
  const [hover, setHover] = useState<Hover | null>(null)
  const unit = unitShort(metric)
  const values = days.flatMap((d) => machines.map((m) => d.cells.get(m)).filter(isActive).map((c) => valueOf(c, metric.code)))
  const scale = heatScale(values)
  const cols = `4.5rem repeat(${days.length}, minmax(5.5rem, 1fr)) 5.5rem`
  const rowTotal = (m: string) => days.reduce((a, d) => a + (isActive(d.cells.get(m)) ? valueOf(d.cells.get(m), metric.code) : 0), 0)
  const dayTotal = (d: DayData) => machines.reduce((a, m) => a + (isActive(d.cells.get(m)) ? valueOf(d.cells.get(m), metric.code) : 0), 0)
  const selIndex = days.findIndex((d) => d.offset === 0)
  const selectedDay = days[selIndex]?.day
  const totalRow = machines.length + 2

  const show = (el: HTMLElement, d: WindowDay, m: string) => {
    const box = ref.current?.getBoundingClientRect()
    const r = el.getBoundingClientRect()
    if (!box) return
    const cell = d.cells.get(m)
    const v = valueOf(cell, metric.code)
    const act = machines.map((x) => d.cells.get(x)).filter(isActive)
    const avg = act.length ? act.reduce((a, c) => a + valueOf(c, metric.code), 0) / act.length : 0
    const t = operatingTime(cell)
    const rows: TooltipRow[] = isActive(cell)
      ? [
          { kind: 'square', color: scale.step(v) >= 0 ? HEAT_STEPS[scale.step(v)] : 'var(--color-subtle)', label: m, value: num(v), unit },
          { kind: 'dash', color: 'var(--color-muted)', label: 'Průměr přístrojů', value: num(avg), unit, strong: false },
          { kind: 'none', label: 'Rozdíl', value: signed(Math.round((v - avg) * 10) / 10), unit, strong: false },
          ...(metric.code !== 'operatingHours' && t
            ? [{ kind: 'none' as const, label: t.start ? 'Provoz' : 'Provozní doba', value: formatOperating(t), strong: false }]
            : []),
        ]
      : [{ kind: 'none', label: m, value: 'bez provozu', strong: false }]
    setHover({
      x: r.left - box.left + r.width / 2 + (r.left - box.left > box.width / 2 ? -r.width / 2 : r.width / 2),
      y: r.top - box.top + r.height / 2,
      title: `${dayLong(d.day)} (${offsetCaption(d.offset)}) · ${m}`,
      rows,
      footer: 'Klik vybere den a přístroj',
    })
  }

  return (
    <div ref={ref} className="relative min-w-0" onPointerLeave={() => setHover(null)}>
      <div className="-m-1 overflow-x-auto p-1">
        <div
          role="group"
          aria-label={`${metricLong(metric)} podle přístroje, ${dayShort(days[0].day)} až ${dayShort(days[days.length - 1].day)}`}
          className="relative grid min-w-[40rem] gap-x-1.5 gap-y-1.5"
          style={{ gridTemplateColumns: cols }}
        >
          {/* selected day: a soft brand column behind header, cells and total */}
          {selIndex >= 0 && (
            <div
              aria-hidden
              className="pointer-events-none -mx-[3px] rounded-md bg-brand-bg"
              style={{ gridColumn: selIndex + 2, gridRow: `1 / span ${totalRow}` }}
            />
          )}

          <span className="relative self-end pb-1 text-label font-medium text-muted uppercase" style={{ gridColumn: 1, gridRow: 1 }}>
            Přístroj
          </span>
          {days.map((d, i) => (
            <span key={d.day} className="relative flex flex-col items-center self-end pt-1.5 pb-1 text-center" style={{ gridColumn: i + 2, gridRow: 1 }}>
              <span className={cn('text-small tabular-nums', d.offset === 0 ? 'font-semibold text-ink' : 'text-ink-2')}>{dayShort(d.day)}</span>
              <span className={cn('text-caption', d.offset === 0 ? 'font-medium text-ink-2' : 'text-muted')}>{offsetCaption(d.offset)}</span>
            </span>
          ))}
          <span
            className="relative self-end pb-1 text-right text-label font-medium text-muted uppercase"
            style={{ gridColumn: days.length + 2, gridRow: 1 }}
          >
            Za 5 dní
          </span>

          {machines.map((m, r) => (
            <div key={m} className="contents">
              {focus === m && (
                <div aria-hidden className="pointer-events-none -mx-1 rounded-md bg-subtle" style={{ gridColumn: '1 / -1', gridRow: r + 2 }} />
              )}
              <span
                className={cn('relative flex items-center text-small', focus === m ? 'font-semibold text-ink' : 'text-ink-2')}
                style={{ gridColumn: 1, gridRow: r + 2 }}
              >
                {m}
              </span>
              {days.map((d, i) => {
                if (d.empty) return null
                const cell = d.cells.get(m)
                const active = isActive(cell)
                const v = valueOf(cell, metric.code)
                const step = active ? scale.step(v) : -1
                const dark = step === 3
                const selected = d.day === selectedDay && focus === m
                const sub = active ? subline(cell, metric) : null
                return (
                  <UiButton
                    key={d.day}
                    aria-label={`${m}, ${dayShort(d.day)} (${offsetCaption(d.offset)}): ${active ? `${num(v)} ${unit}${sub ? `, ${sub}` : ''}` : 'bez provozu'}`}
                    aria-pressed={selected}
                    data-no-press=""
                    onClick={() => onPick(d.day, m)}
                    onPointerEnter={(e) => show(e.currentTarget, d, m)}
                    onFocus={(e) => show(e.currentTarget, d, m)}
                    onBlur={() => setHover(null)}
                    className={cn(
                      'relative flex h-14 min-w-0 cursor-pointer flex-col items-center justify-center gap-0.5 rounded-sm outline-none',
                      'hover:ring-1 hover:ring-ink/40 focus-visible:ring-2 focus-visible:ring-ink',
                      !active && 'bg-subtle/60',
                      active && step < 0 && 'bg-subtle',
                      selected && 'ring-2 ring-ink hover:ring-2 hover:ring-ink',
                    )}
                    style={{ gridColumn: i + 2, gridRow: r + 2, background: step >= 0 ? HEAT_STEPS[step] : undefined }}
                  >
                    <span
                      className={cn(
                        'text-h3 leading-none tabular-nums',
                        !active ? 'text-muted' : dark ? 'font-semibold text-on-strong' : 'font-semibold text-ink',
                      )}
                    >
                      {active ? num(v) : '–'}
                    </span>
                    {sub && <span className={cn('text-caption tabular-nums', dark ? 'text-on-strong/85' : 'text-ink-2')}>{sub}</span>}
                  </UiButton>
                )
              })}
              <span
                className={cn('relative flex items-center justify-end text-body tabular-nums', focus === m ? 'font-semibold' : 'text-ink')}
                style={{ gridColumn: days.length + 2, gridRow: r + 2 }}
              >
                {num(rowTotal(m))}
              </span>
            </div>
          ))}

          {/* days without any activity: one block over all machine rows */}
          {days.map((d, i) =>
            d.empty ? (
              <div
                key={d.day}
                aria-label={`${dayShort(d.day)}: bez dat`}
                className="relative flex items-center justify-center rounded-sm border border-dashed border-line-strong px-2 text-center text-caption text-muted"
                style={{ gridColumn: i + 2, gridRow: `2 / span ${machines.length}` }}
              >
                <span>
                  Bez dat
                  <br />
                  žádný přístroj neozařoval
                </span>
              </div>
            ) : null,
          )}

          <span className="relative border-t border-line pt-2 text-small font-semibold" style={{ gridColumn: 1, gridRow: totalRow }}>
            Celkem
          </span>
          {days.map((d, i) => (
            <span
              key={d.day}
              className={cn('relative border-t border-line pt-2 text-center text-small tabular-nums', d.offset === 0 ? 'font-semibold' : 'text-ink-2')}
              style={{ gridColumn: i + 2, gridRow: totalRow }}
            >
              {d.empty ? '' : num(dayTotal(d))}
            </span>
          ))}
          <span
            className="relative border-t border-line pt-2 text-right text-small font-semibold tabular-nums"
            style={{ gridColumn: days.length + 2, gridRow: totalRow }}
          >
            {num(machines.reduce((a, m) => a + rowTotal(m), 0))}
          </span>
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
