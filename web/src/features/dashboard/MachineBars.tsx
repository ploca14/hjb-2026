import { useState } from 'react'
import { ChartLegend, ChartTooltip, type TooltipRow } from '../../components/charts/ChartTooltip'
import { useElementWidth } from '../../components/charts/useElementWidth'
import { cn } from '../../lib/cn'
import { completedOf, dayLong, formatOperating, isActive, isWeekend, niceScale, num, remainingOf, type DayData } from './data'

/** Fill of the „zbývá“ segment: a light tint of the ink, so the solid part reads as done and the rest as still open. */
const REMAINING_FILL = 'color-mix(in oklab, var(--color-ink) 13%, var(--color-surface))'

// Label column (machine name) and the gutter for the total after the bar; the plot is what's left.
const LABEL_W = 48
const END_W = 48
/** A segment narrower than this keeps its number in the tooltip only. */
const MIN_LABEL_PX = 28
/** The axis never ends below 60 patients, so bars of different days compare at one scale. */
const AXIS_FLOOR = 60

const grow = 'transition-[width,left] duration-200 ease-(--ease-out) motion-reduce:transition-none'

/**
 * „Průběh ozařování“: one bar per machine for the selected day, 24 px thick, from a shared baseline.
 * With the API's split (`progress`): odzářeno in ink, a 2 px gap, then zbývá as a light tint; a segment carries its
 * number only when the bar has both, and the day's total follows the bar. Without it (an older backend): plain grey
 * count bars and a note in place of the legend, so nobody reads them as progress. Bar widths ease for 200 ms when the
 * day changes (none under reduced motion).
 */
export function MachineBars({ machines, day, progress }: { machines: string[]; day: DayData; progress: boolean }) {
  const { ref, width } = useElementWidth<HTMLDivElement>()
  const [hover, setHover] = useState<{ m: string; y: number } | null>(null)
  const rows = machines.map((m) => {
    const cell = day.cells.get(m)
    const total = cell?.treatedPatients ?? 0
    const done = progress ? completedOf(cell) : total
    const rest = progress ? (remainingOf(cell) ?? 0) : 0
    return { m, cell, active: isActive(cell), done, rest, total: done + rest }
  })
  const scale = niceScale(Math.max(AXIS_FLOOR, ...rows.map((r) => r.total)))
  const pct = (v: number) => `${(v / scale.max) * 100}%`
  const plotPx = Math.max(0, width - LABEL_W - END_W)
  const fits = (v: number) => (v / scale.max) * plotPx >= MIN_LABEL_PX
  const split = (r: { done: number; rest: number }) => progress && r.done > 0 && r.rest > 0

  const tip = hover && rows.find((r) => r.m === hover.m)
  const tipRows: TooltipRow[] = !tip
    ? []
    : !tip.active
      ? [{ kind: 'none', label: tip.m, value: 'neozařoval', strong: false }]
      : [
          ...(progress
            ? [
                { kind: 'square' as const, color: 'var(--color-ink)', label: 'Odzářeno', value: num(tip.done), unit: 'pac.' },
                { kind: 'square' as const, color: REMAINING_FILL, label: 'Zbývá', value: num(tip.rest), unit: 'pac.' },
                { kind: 'none' as const, label: 'Celkem', value: num(tip.total), unit: 'pac.' },
              ]
            : [{ kind: 'square' as const, color: 'var(--bar-soft)', label: 'Ozařovaní pacienti', value: num(tip.total), unit: 'pac.' }]),
          { kind: 'none', label: 'Provozní doba', value: formatOperating(tip.cell!), strong: false },
        ]

  const summary = rows
    .map((r) => `${r.m} ${!r.active ? 'neozařoval' : progress ? `odzářeno ${num(r.done)}, zbývá ${num(r.rest)}` : num(r.total)}`)
    .join('; ')

  return (
    <div ref={ref} className="relative" onPointerLeave={() => setHover(null)}>
      <div role="img" aria-label={day.empty ? `Průběh ozařování, ${dayLong(day.day)}: bez dat.` : `Průběh ozařování, ${dayLong(day.day)}: ${summary}.`}>
        <div className="relative">
          {/* gridlines behind the bars */}
          <div aria-hidden className="pointer-events-none absolute inset-y-0" style={{ left: LABEL_W, right: END_W }}>
            {scale.ticks.map((t) => (
              <span key={t} className={cn('absolute inset-y-0 w-px', t === 0 ? 'bg-line-strong' : 'bg-line')} style={{ left: pct(t) }} />
            ))}
          </div>
          <ul className="relative m-0 flex list-none flex-col gap-2 p-0">
            {rows.map((r) => (
              <li
                key={r.m}
                className="flex h-8 items-center"
                onPointerEnter={(e) => !day.empty && setHover({ m: r.m, y: e.currentTarget.offsetTop + e.currentTarget.offsetHeight / 2 })}
              >
                <span className="shrink-0 text-small font-medium text-ink" style={{ width: LABEL_W }}>
                  {r.m}
                </span>
                <span className="relative h-6 flex-1" style={{ marginRight: END_W }}>
                  {r.active ? (
                    <>
                      <span
                        className={cn('absolute inset-y-0 left-0 flex items-center justify-end overflow-hidden rounded-r-[4px]', grow, progress ? 'bg-ink' : 'bg-[var(--bar-soft)]')}
                        style={{ width: pct(r.done) }}
                      >
                        {split(r) && fits(r.done) && <span className="px-2 text-caption font-semibold text-on-strong tabular-nums">{num(r.done)}</span>}
                      </span>
                      {progress && r.rest > 0 && (
                        <span
                          className={cn('absolute inset-y-0 flex items-center justify-end overflow-hidden rounded-r-[4px]', grow)}
                          style={{
                            left: r.done > 0 ? `calc(${pct(r.done)} + 2px)` : 0,
                            width: r.done > 0 ? `max(0px, calc(${pct(r.rest)} - 2px))` : pct(r.rest),
                            background: REMAINING_FILL,
                          }}
                        >
                          {split(r) && fits(r.rest) && <span className="px-2 text-caption font-medium text-ink-2 tabular-nums">{num(r.rest)}</span>}
                        </span>
                      )}
                      <span className={cn('absolute top-1/2 -translate-y-1/2 pl-2 text-small font-semibold whitespace-nowrap text-ink tabular-nums', grow)} style={{ left: pct(r.total) }}>
                        {num(r.total)}
                      </span>
                    </>
                  ) : day.empty ? null : (
                    <span className="absolute inset-y-0 left-2 flex items-center text-small text-muted">–</span>
                  )}
                </span>
              </li>
            ))}
          </ul>
          {/* a day without activity: one dashed block over the plot, as tall as the bars, so nothing below moves */}
          {day.empty && (
            <div
              aria-hidden
              className="absolute inset-y-0 flex items-center justify-center rounded-sm border border-dashed border-line-strong bg-surface text-caption text-muted"
              style={{ left: LABEL_W, right: END_W }}
            >
              {isWeekend(day.day) ? 'Bez dat · víkend' : 'Bez dat'}
            </div>
          )}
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
      {/* legend under the plot; without the split, a note in its place (one line, so the card keeps its height) */}
      <div className="mt-3 flex min-h-4 items-center" style={{ marginLeft: LABEL_W }}>
        {progress ? (
          <ChartLegend
            items={[
              { kind: 'square', color: 'var(--color-ink)', label: 'Odzářeno pacientů' },
              { kind: 'square', color: REMAINING_FILL, label: 'Zbývá pacientů' },
            ]}
          />
        ) : (
          <p className="m-0 text-caption text-muted">Počet ozařovaných pacientů. Rozdělení na odzářené a zbývající server zatím neposílá.</p>
        )}
      </div>
      {tip && hover && <ChartTooltip open x={width * 0.55} y={hover.y} containerWidth={width} title={`${dayLong(day.day)} · ${tip.m}`} rows={tipRows} />}
    </div>
  )
}
