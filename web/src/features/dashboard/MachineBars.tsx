import { motion, useReducedMotion, type Transition } from 'motion/react'
import { useState } from 'react'
import { ChartTooltip, type TooltipRow } from '../../components/charts/ChartTooltip'
import { useElementWidth } from '../../components/charts/useElementWidth'
import { easeOut } from '../../components/ui/motion'
import { cn } from '../../lib/cn'
import { DONE, REST, completedOf, dayFull, dayLong, formatOperating, isActive, niceScale, num, remainingOf, type DayData } from './data'

// Label column (machine name) and the gutter for the total after the bar; the plot is what's left.
const LABEL_W = 44
const END_W = 36
/** A segment narrower than this keeps its number in the tooltip only. */
const MIN_LABEL_PX = 24
/** The axis never ends below 60 patients, so the days compare at one scale. */
const AXIS_FLOOR = 60
const GAP = 2

/** Width changes when the day changes: 220 ms ease-out, as transforms (Motion layout), never on first paint. */
const grow: Transition = { duration: 0.22, ease: easeOut }

/**
 * „Průběh ozařování“: one 18 px bar per machine for the selected day, from a shared baseline. Blue is what is
 * already irradiated, then a 2 px gap and orange for the patients still waiting; each segment carries its number when
 * it is wide enough, the day's total follows the bar. Hovering a row shows all numbers and the operating time. In a
 * card taller than the bars (beside the table) the rows spread over the height.
 */
export function MachineBars({ machines, day, latest }: { machines: string[]; day: DayData; latest: string }) {
  const { ref, width } = useElementWidth<HTMLDivElement>()
  const reduce = useReducedMotion() ?? false
  const [hover, setHover] = useState<{ m: string; y: number } | null>(null)
  const rows = machines.map((m) => {
    const cell = day.cells.get(m)
    const done = completedOf(cell)
    const rest = remainingOf(cell)
    return { m, cell, active: isActive(cell), done, rest, total: done + rest }
  })
  const scale = niceScale(Math.max(AXIS_FLOOR, ...rows.map((r) => r.total)), 6)
  const frac = (v: number) => v / scale.max
  const pct = (v: number) => `${frac(v) * 100}%`
  const plotPx = Math.max(0, width - LABEL_W - END_W)
  const fits = (v: number) => frac(v) * plotPx >= MIN_LABEL_PX
  const empty = day.empty

  const tip = hover && rows.find((r) => r.m === hover.m)
  const tipRows: TooltipRow[] = !tip
    ? []
    : !tip.active
      ? [{ kind: 'none', label: tip.m, value: 'neozařoval', strong: false }]
      : [
          { kind: 'square', color: DONE, label: 'Odzářeno', value: num(tip.done), unit: 'pac.' },
          { kind: 'square', color: REST, label: 'Zbývá', value: num(tip.rest), unit: 'pac.' },
          { kind: 'none', label: 'Celkem', value: num(tip.total), unit: 'pac.' },
          { kind: 'none', label: 'Provozní doba', value: formatOperating(tip.cell!), strong: false },
        ]

  const summary = rows.map((r) => `${r.m} ${r.active ? `odzářeno ${num(r.done)}, zbývá ${num(r.rest)}` : 'neozařoval'}`).join('; ')
  const emptyNote = day.day > latest ? `Bez dat. Data z ARIA jsou do ${dayFull(latest)}.` : 'Ten den žádný přístroj neozařoval.'

  return (
    <div ref={ref} className="relative flex h-full flex-col" onPointerLeave={() => setHover(null)}>
      <div role="img" aria-label={`Průběh ozařování, ${dayLong(day.day)}: ${empty ? emptyNote : `${summary}.`}`} className="flex flex-1 flex-col">
        <div className="relative flex-1">
          {/* gridlines behind the bars */}
          <div aria-hidden className="pointer-events-none absolute inset-y-0" style={{ left: LABEL_W, right: END_W }}>
            {scale.ticks.map((t) => (
              <span key={t} className={cn('absolute inset-y-0 w-px', t === 0 ? 'bg-line-strong' : 'bg-line')} style={{ left: pct(t) }} />
            ))}
          </div>
          <ul className="relative m-0 flex h-full list-none flex-col justify-around gap-1 p-0">
            {rows.map((r) => (
              <li
                key={r.m}
                className="flex h-4 items-center"
                onPointerEnter={(e) => !empty && setHover({ m: r.m, y: e.currentTarget.offsetTop + e.currentTarget.offsetHeight / 2 })}
              >
                <span className="shrink-0 text-caption font-semibold text-ink" style={{ width: LABEL_W }}>
                  {r.m}
                </span>
                <span className="relative h-4 flex-1" style={{ marginRight: END_W }}>
                  {r.active ? (
                    <>
                      {r.done > 0 && (
                        <motion.span
                          layout={!reduce}
                          transition={grow}
                          className="absolute inset-y-0 left-0"
                          style={{ width: pct(r.done), background: DONE, borderRadius: '0px 4px 4px 0px' }}
                        />
                      )}
                      {r.rest > 0 && (
                        <motion.span
                          layout={!reduce}
                          transition={grow}
                          className="absolute inset-y-0"
                          style={{
                            left: r.done > 0 ? `calc(${pct(r.done)} + ${GAP}px)` : 0,
                            width: r.done > 0 ? `max(0px, calc(${pct(r.rest)} - ${GAP}px))` : pct(r.rest),
                            background: REST,
                            borderRadius: '0px 4px 4px 0px',
                          }}
                        />
                      )}
                      {/* numbers sit apart from the bars, anchored at a segment's right end, so scaling never stretches them */}
                      {r.done > 0 && r.rest > 0 && fits(r.done) && (
                        <motion.span
                          layout={reduce ? false : 'position'}
                          transition={grow}
                          className="absolute inset-y-0 flex items-center pr-1.5 text-caption font-semibold text-on-strong tabular-nums"
                          style={{ right: `calc(100% - ${pct(r.done)})` }}
                        >
                          {num(r.done)}
                        </motion.span>
                      )}
                      {r.done > 0 && r.rest > 0 && fits(r.rest) && (
                        <motion.span
                          layout={reduce ? false : 'position'}
                          transition={grow}
                          className="absolute inset-y-0 flex items-center pr-1.5 text-caption font-semibold text-ink tabular-nums"
                          style={{ right: `calc(100% - ${pct(r.total)})` }}
                        >
                          {num(r.rest)}
                        </motion.span>
                      )}
                      <motion.span
                        layout={reduce ? false : 'position'}
                        transition={grow}
                        className="absolute inset-y-0 flex items-center pl-1.5 text-caption font-semibold whitespace-nowrap text-ink tabular-nums"
                        style={{ left: pct(r.total) }}
                      >
                        {num(r.total)}
                      </motion.span>
                    </>
                  ) : empty ? null : (
                    <span className="absolute inset-y-0 left-2 flex items-center text-small text-muted">–</span>
                  )}
                </span>
              </li>
            ))}
          </ul>
          {/* a day without activity: one quiet line over the plot; the rows keep their height, so nothing below moves */}
          {empty && (
            <p aria-hidden className="absolute inset-y-0 m-0 flex items-center justify-center text-small text-muted" style={{ left: LABEL_W, right: END_W }}>
              <span className="rounded-sm bg-surface px-2 py-1">{emptyNote}</span>
            </p>
          )}
        </div>
        {/* value axis */}
        <div aria-hidden className="relative mt-1 h-4" style={{ marginLeft: LABEL_W, marginRight: END_W }}>
          {scale.ticks.map((t) => (
            <span key={t} className="absolute -translate-x-1/2 text-caption text-muted tabular-nums" style={{ left: pct(t) }}>
              {num(t)}
            </span>
          ))}
        </div>
      </div>
      {tip && hover && (
        <ChartTooltip
          open
          x={LABEL_W + plotPx * frac(tip.active ? tip.total : 0)}
          y={hover.y}
          containerWidth={width}
          title={`${dayLong(day.day)} · ${tip.m}`}
          rows={tipRows}
        />
      )}
    </div>
  )
}
