import { useState } from 'react'
import { ChartTooltip, type TooltipRow } from '../../components/charts/ChartTooltip'
import { useElementWidth } from '../../components/charts/useElementWidth'
import { cn } from '../../lib/cn'
import { completedOf, dayLong, isActive, niceScale, num, remainingOf, signed, unitShort, valueOf, type DayData, type Metric } from './data'

/**
 * „Průběh ozařování“ is possible once the API says how many patients are still to irradiate (`remainingPatients`).
 * Only for the patient count; until then the bars show the plain indicator.
 */
export const showsProgress = (machines: string[], day: DayData, metric: Metric) => {
  if (metric.code !== 'treatedPatients') return false
  // Only a day in progress: some patients done and a real share still to go. A fully planned future day or a past
  // day with a few leftover open appointments shows the plain count.
  const cells = machines.map((m) => day.cells.get(m)).filter(isActive)
  const done = cells.reduce((a, c) => a + completedOf(c), 0)
  const rest = cells.reduce((a, c) => a + (remainingOf(c) ?? 0), 0)
  return done > 0 && rest >= 0.1 * (done + rest)
}

/** Fill of the „zbývá“ segment: a soft tint of the bar colour. */
export const REMAINING_FILL = 'color-mix(in oklab, var(--color-ink) 14%, var(--color-surface))'

/**
 * One bar per machine for the selected day, with the machines' average as a dashed line. Bars grow from a shared
 * baseline, 20 px thick, rounded only at the value end; the busiest machine gets „nejvíc“ beside its value.
 * With `remainingPatients` in the data it becomes the assignment's „Průběh ozařování“: odzářeno solid, then a 2 px
 * gap and zbývá as a soft tint, so the whole bar is the day's plan.
 */
export function MachineBars({ machines, day, metric, focus }: { machines: string[]; day: DayData; metric: Metric; focus: string | null }) {
  const { ref, width } = useElementWidth<HTMLDivElement>()
  const [hover, setHover] = useState<{ m: string; y: number } | null>(null)
  const unit = unitShort(metric)
  const stacked = showsProgress(machines, day, metric)
  const rows = machines.map((m) => {
    const cell = day.cells.get(m)
    // Stacked: the solid part is odzářeno, the tint zbývá, so the whole bar is the day's plan (treatedPatients).
    return { m, active: isActive(cell), v: stacked ? completedOf(cell) : valueOf(cell, metric.code), rest: stacked ? remainingOf(cell) : undefined }
  })
  const act = rows.filter((r) => r.active)
  const avg = act.length ? act.reduce((a, r) => a + r.v, 0) / act.length : 0
  const top = Math.max(0, ...act.map((r) => r.v))
  const scale = niceScale(Math.max(top, ...(stacked ? act.map((r) => r.v + (r.rest ?? 0)) : [])))
  const busiest = top > 0 ? act.filter((r) => r.v === top).map((r) => r.m) : []
  const pct = (v: number) => `${(v / scale.max) * 100}%`
  const label = 'w-10'

  const tip = hover && rows.find((r) => r.m === hover.m)
  const tipRows: TooltipRow[] = tip
    ? tip.active
      ? [
          { kind: 'square', color: 'var(--color-ink)', label: tip.m, value: num(tip.v), unit },
          { kind: 'dash', color: 'var(--color-muted)', label: 'Průměr přístrojů', value: num(avg), unit, strong: false },
          { kind: 'none', label: 'Rozdíl', value: signed(Math.round((tip.v - avg) * 10) / 10), unit, strong: false },
          ...(stacked && tip.rest != null ? [{ kind: 'square' as const, color: REMAINING_FILL, label: 'Zbývá', value: num(tip.rest), unit }] : []),
        ]
      : [{ kind: 'none', label: tip.m, value: 'bez provozu', strong: false }]
    : []

  return (
    <div ref={ref} className="relative" onPointerLeave={() => setHover(null)}>
      <div role="img" aria-label={`${metric.displayName}, ${dayLong(day.day)}: ${rows.map((r) => `${r.m} ${r.active ? num(r.v) : 'bez provozu'}`).join(', ')}; průměr ${num(avg)}.`}>
        <div className="relative">
          {/* gridlines + average, behind the bars */}
          <div aria-hidden className={cn('pointer-events-none absolute inset-y-0 right-14 left-12')}>
            {scale.ticks.map((t) => (
              <span key={t} className={cn('absolute inset-y-0 w-px', t === 0 ? 'bg-line-strong' : 'bg-line')} style={{ left: pct(t) }} />
            ))}
            {avg > 0 && (
              <span
                className="absolute -inset-y-1 w-0 border-l-[1.5px] border-dashed border-muted"
                style={{ left: pct(avg) }}
              />
            )}
          </div>
          <ul className="relative m-0 flex list-none flex-col gap-2.5 p-0">
            {rows.map((r) => {
              const dim = focus != null && focus !== r.m
              return (
                <li
                  key={r.m}
                  className="flex h-7 items-center"
                  onPointerEnter={(e) => setHover({ m: r.m, y: e.currentTarget.offsetTop + e.currentTarget.offsetHeight / 2 })}
                >
                  <span className={cn(label, 'shrink-0 text-small', focus === r.m ? 'font-semibold text-ink' : 'text-ink-2')}>{r.m}</span>
                  <span className="relative mr-14 ml-2 h-5 flex-1">
                    {r.active ? (
                      <>
                        <span
                          className={cn(
                            'absolute inset-y-0 left-0 rounded-r-[4px] transition-[width,background-color] duration-200 ease-out motion-reduce:transition-none',
                            // Soft grey by default (bklit-style); the chosen or hovered machine is solid ink.
                            focus === r.m || hover?.m === r.m ? 'bg-ink' : dim ? 'bg-line-strong' : 'bg-[var(--bar-soft)]',
                          )}
                          style={{ width: pct(r.v) }}
                        />
                        {stacked && r.rest ? (
                          <span
                            className="absolute inset-y-0 rounded-r-[4px]"
                            style={{ left: `calc(${pct(r.v)} + 2px)`, width: `max(0px, calc(${pct(r.rest)} - 2px))`, background: REMAINING_FILL }}
                          />
                        ) : null}
                        <span
                          className="absolute top-1/2 -translate-y-1/2 pl-1.5 text-small whitespace-nowrap tabular-nums"
                          style={{ left: pct(r.v + (stacked ? (r.rest ?? 0) : 0)) }}
                        >
                          <span className="font-semibold text-ink">{num(r.v)}</span>
                          {stacked && r.rest != null && <span className="ml-1 text-caption text-muted">+ {num(r.rest)} zbývá</span>}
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
        <div aria-hidden className="relative mt-2 mr-14 ml-12 h-4">
          {scale.ticks.map((t) => (
            <span key={t} className="absolute -translate-x-1/2 text-[11px] text-muted tabular-nums" style={{ left: pct(t) }}>
              {num(t)}
            </span>
          ))}
        </div>
        <div aria-hidden className="mt-1 flex justify-between text-[11px] text-muted">
          <span>{metric.unit}</span>
          {avg > 0 && <span className="tabular-nums">Ø {num(avg)} na přístroj</span>}
        </div>
      </div>
      {tip && hover && (
        <ChartTooltip open x={width * 0.55} y={hover.y} containerWidth={width} title={`${dayLong(day.day)} · ${tip.m}`} rows={tipRows} />
      )}
    </div>
  )
}
