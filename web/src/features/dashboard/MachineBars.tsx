import { useState } from 'react'
import { ChartTooltip, type TooltipRow } from '../../components/charts/ChartTooltip'
import { useElementWidth } from '../../components/charts/useElementWidth'
import { cn } from '../../lib/cn'
import { dayLong, isActive, niceScale, num, signed, unitShort, valueOf, type DayData, type Metric } from './data'

/**
 * One bar per machine for the selected day, with the machines' average as a dashed line. Bars grow from a shared
 * baseline, 20 px thick, rounded only at the value end; the busiest machine gets „nejvíc“ beside its value.
 */
export function MachineBars({ machines, day, metric, focus }: { machines: string[]; day: DayData; metric: Metric; focus: string | null }) {
  const { ref, width } = useElementWidth<HTMLDivElement>()
  const [hover, setHover] = useState<{ m: string; y: number } | null>(null)
  const unit = unitShort(metric)
  const rows = machines.map((m) => {
    const cell = day.cells.get(m)
    return { m, active: isActive(cell), v: valueOf(cell, metric.code) }
  })
  const act = rows.filter((r) => r.active)
  const avg = act.length ? act.reduce((a, r) => a + r.v, 0) / act.length : 0
  const top = Math.max(0, ...act.map((r) => r.v))
  const scale = niceScale(top)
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
                        <span
                          className="absolute top-1/2 -translate-y-1/2 pl-1.5 text-small whitespace-nowrap tabular-nums"
                          style={{ left: pct(r.v) }}
                        >
                          <span className="font-semibold text-ink">{num(r.v)}</span>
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
