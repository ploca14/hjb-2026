import { useState } from 'react'
import { ChartLegend, ChartTooltip, type LegendEntry, type TooltipRow } from '../../components/charts/ChartTooltip'
import { useElementWidth } from '../../components/charts/useElementWidth'
import { cn } from '../../lib/cn'
import { completedOf, dayLong, isActive, niceScale, num, remainingOf, showsProgress, signed, unitShort, valueOf, type DayData, type Metric } from './data'

/** Fill of the „zbývá“ segment: a light tint of the ink, so the solid part reads as done and the rest as still open. */
const REMAINING_FILL = 'color-mix(in oklab, var(--color-ink) 13%, var(--color-surface))'

// Label column (machine name) and the gutter for the value after the bar; the plot is what's left.
const LABEL_W = 48
const END_W = 56
/** A segment narrower than this keeps its number in the tooltip only. */
const MIN_LABEL_PX = 26

const grow = 'transition-[width,left,opacity,background-color] duration-200 ease-(--ease-out) motion-reduce:transition-none'

/**
 * One bar per machine for the selected day, from a shared baseline, 24 px thick, rounded only at the value end.
 * Progress mode (the assignment's „Průběh ozařování“): odzářeno in ink with its number inside, a 2 px gap, then zbývá
 * as a light tint with its number inside; the day's total follows the bar. Plain mode: the indicator as soft grey
 * bars (the chosen machine in ink) with the machines' average as a dashed line. The legend sits under the axis in both.
 * Bar widths ease for 200 ms when the day changes (none under reduced motion).
 */
export function MachineBars({ machines, day, metric, focus }: { machines: string[]; day: DayData; metric: Metric; focus: string | null }) {
  const { ref, width } = useElementWidth<HTMLDivElement>()
  const [hover, setHover] = useState<{ m: string; y: number } | null>(null)
  const unit = unitShort(metric)
  const stacked = showsProgress(machines, day, metric)
  const rows = machines.map((m) => {
    const cell = day.cells.get(m)
    const done = stacked ? completedOf(cell) : valueOf(cell, metric.code)
    const rest = stacked ? (remainingOf(cell) ?? 0) : 0
    return { m, active: isActive(cell), done, rest, total: done + rest }
  })
  const act = rows.filter((r) => r.active)
  const avg = act.length ? act.reduce((a, r) => a + r.total, 0) / act.length : 0
  const top = Math.max(0, ...act.map((r) => r.total))
  const scale = niceScale(top)
  const busiest = !stacked && top > 0 ? act.filter((r) => r.total === top).map((r) => r.m) : []
  const pct = (v: number) => `${(v / scale.max) * 100}%`
  const plotPx = Math.max(0, width - LABEL_W - END_W)
  const fits = (v: number) => v > 0 && (v / scale.max) * plotPx >= MIN_LABEL_PX
  // Numbers inside the segments only when the bar has both; a whole-bar segment would just repeat the total after it.
  const split = (r: { done: number; rest: number }) => stacked && r.done > 0 && r.rest > 0

  const tip = hover && rows.find((r) => r.m === hover.m)
  const tipRows: TooltipRow[] = !tip
    ? []
    : !tip.active
      ? [{ kind: 'none', label: tip.m, value: 'bez provozu', strong: false }]
      : stacked
        ? [
            { kind: 'square', color: 'var(--color-ink)', label: 'Odzářeno', value: num(tip.done), unit },
            { kind: 'square', color: REMAINING_FILL, label: 'Zbývá', value: num(tip.rest), unit },
            { kind: 'none', label: 'Celkem', value: num(tip.total), unit },
          ]
        : [
            { kind: 'square', color: 'var(--color-ink)', label: tip.m, value: num(tip.total), unit },
            { kind: 'dash', color: 'var(--color-muted)', label: 'Průměr přístrojů', value: num(avg), unit, strong: false },
            { kind: 'none', label: 'Rozdíl', value: signed(Math.round((tip.total - avg) * 10) / 10), unit, strong: false },
          ]

  const legend: LegendEntry[] = stacked
    ? [
        { kind: 'square', color: 'var(--color-ink)', label: 'Odzářeno pacientů' },
        { kind: 'square', color: REMAINING_FILL, label: 'Zbývá pacientů' },
      ]
    : [
        { kind: 'square', color: focus ? 'var(--color-ink)' : 'var(--bar-soft)', label: focus ?? 'Přístroj' },
        ...(focus ? [{ kind: 'square' as const, color: 'var(--color-line-strong)', label: 'Ostatní' }] : []),
        { kind: 'dash', color: 'var(--color-muted)', label: `Průměr ${num(avg)} ${unit}` },
      ]

  const summary = stacked
    ? rows.map((r) => `${r.m} ${r.active ? `odzářeno ${num(r.done)}, zbývá ${num(r.rest)}` : 'bez provozu'}`).join('; ')
    : `${rows.map((r) => `${r.m} ${r.active ? num(r.total) : 'bez provozu'}`).join(', ')}; průměr ${num(avg)}`

  return (
    <div ref={ref} className="relative" onPointerLeave={() => setHover(null)}>
      <div role="img" aria-label={`${stacked ? 'Průběh ozařování' : metric.displayName}, ${dayLong(day.day)}: ${summary}.`}>
        <div className="relative">
          {/* gridlines (+ the average in plain mode), behind the bars */}
          <div aria-hidden className="pointer-events-none absolute inset-y-0" style={{ left: LABEL_W, right: END_W }}>
            {scale.ticks.map((t) => (
              <span key={t} className={cn('absolute inset-y-0 w-px', t === 0 ? 'bg-line-strong' : 'bg-line')} style={{ left: pct(t) }} />
            ))}
            {!stacked && avg > 0 && (
              <span className={cn('absolute -inset-y-1 w-0 border-l-[1.5px] border-dashed border-muted', grow)} style={{ left: pct(avg) }} />
            )}
          </div>
          <ul className="relative m-0 flex list-none flex-col gap-2 p-0">
            {rows.map((r) => {
              const dim = focus != null && focus !== r.m
              const strong = !stacked && (focus === r.m || hover?.m === r.m)
              return (
                <li
                  key={r.m}
                  className="flex h-8 items-center"
                  onPointerEnter={(e) => setHover({ m: r.m, y: e.currentTarget.offsetTop + e.currentTarget.offsetHeight / 2 })}
                >
                  <span className={cn('shrink-0 text-small', focus === r.m ? 'font-semibold text-ink' : 'text-ink-2')} style={{ width: LABEL_W }}>
                    {r.m}
                  </span>
                  <span className="relative h-6 flex-1" style={{ marginRight: END_W }}>
                    {r.active ? (
                      <>
                        <span
                          className={cn(
                            'absolute inset-y-0 left-0 flex items-center justify-end overflow-hidden rounded-r-[4px]',
                            grow,
                            stacked ? 'bg-ink' : strong ? 'bg-ink' : dim ? 'bg-line-strong' : 'bg-[var(--bar-soft)]',
                            stacked && dim && 'opacity-35',
                          )}
                          style={{ width: pct(r.done) }}
                        >
                          {split(r) && fits(r.done) && <span className="px-2 text-caption font-semibold text-on-strong tabular-nums">{num(r.done)}</span>}
                        </span>
                        {stacked && r.rest > 0 && (
                          <span
                            className={cn('absolute inset-y-0 flex items-center justify-end overflow-hidden rounded-r-[4px]', grow, dim && 'opacity-35')}
                            style={{
                              left: r.done > 0 ? `calc(${pct(r.done)} + 2px)` : 0,
                              width: r.done > 0 ? `max(0px, calc(${pct(r.rest)} - 2px))` : pct(r.rest),
                              background: REMAINING_FILL,
                            }}
                          >
                            {split(r) && fits(r.rest) && <span className="px-2 text-caption font-medium text-ink-2 tabular-nums">{num(r.rest)}</span>}
                          </span>
                        )}
                        <span
                          className={cn('absolute top-1/2 -translate-y-1/2 pl-2 text-small whitespace-nowrap tabular-nums', grow)}
                          style={{ left: pct(r.total) }}
                        >
                          <span className={cn(stacked ? 'text-ink-2' : 'font-semibold text-ink', dim && 'text-muted')}>{num(r.total)}</span>
                          {busiest.includes(r.m) && <span className="ml-1.5 text-caption text-muted">nejvíc</span>}
                        </span>
                      </>
                    ) : (
                      <span className="absolute inset-y-0 left-1 flex items-center text-caption text-muted">bez provozu</span>
                    )}
                  </span>
                </li>
              )
            })}
          </ul>
        </div>
        {/* x axis */}
        <div aria-hidden className="relative mt-2 h-4" style={{ marginLeft: LABEL_W, marginRight: END_W }}>
          {scale.ticks.map((t) => (
            <span key={t} className="absolute -translate-x-1/2 text-[11px] text-muted tabular-nums" style={{ left: pct(t) }}>
              {num(t)}
            </span>
          ))}
        </div>
      </div>
      {/* legend under the plot; the unit closes the axis on the right */}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <ChartLegend items={legend} />
        <span aria-hidden className="text-[11px] text-muted">
          {metric.unit}
        </span>
      </div>
      {tip && hover && (
        <ChartTooltip open x={width * 0.55} y={hover.y} containerWidth={width} title={`${dayLong(day.day)} · ${tip.m}`} rows={tipRows} />
      )}
    </div>
  )
}
