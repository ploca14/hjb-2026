import { Button as UiButton } from '@ui-sdk/react/button'
import { useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { cn } from '../../lib/cn'
import type { DaySource } from './DayControl'
import { dayShort, formatOperating, isActive, metricLong, metricTab, num, valueOf, type DayData, type Metric, type WindowDay } from './data'

export type MachineTableProps = {
  machines: string[]
  /** Machine name → model from Správa → Číselníky („TrueBeam“), shown muted under the name. */
  models?: Map<string, string>
  /** The five days Datum −2 … Datum +2, from `workdayWindow`. */
  days: WindowDay[]
  metric: Metric
  /** Last day with data; later days have no values and can't be selected. */
  latest: string
  onDay: (day: string) => void
  /** How the last day change was asked for; a key press doesn't slide the columns. */
  source: RefObject<DaySource>
}

/**
 * How high a count is, as a grey pill behind the number. The lower half of the window's range stays plain, so most of
 * the table stays calm; the upper half splits into sixths of the range, three steps OKLCH L 0.955 / 0.89 / 0.825 (#f0f0f0, #dbdbdb, #c5c5c5) as ink alpha. Checked with the dataviz
 * ordinal validator: one hue (neutral, so it never reads as the chart's blue or orange or as a status colour),
 * monotone, steps ≥ 0.06 ΔL apart, black text ≥ 12:1 on the darkest. The pale end is below the 2:1 mark floor on
 * purpose: every pill prints its number, the tint only ranks it.
 */
const LEVEL_BG = ['', 'bg-ink/[0.059]', 'bg-ink/[0.141]', 'bg-ink/[0.227]']

/**
 * Rank of a value within the window's min → max (zeros and machines that did not run excluded): 0 for the lower half,
 * then 1 / 2 / 3 per sixth of the range; −1 for a zero. One value across the whole window stays plain.
 */
function levelScale(values: number[]) {
  const vs = values.filter((v) => v > 0)
  if (!vs.length) return () => -1
  const lo = Math.min(...vs)
  const hi = Math.max(...vs)
  return (v: number) => (v <= 0 ? -1 : hi === lo ? 0 : Math.max(0, Math.min(3, Math.floor(((v - lo) / (hi - lo)) * 6) - 2)))
}

const easeOut = 'cubic-bezier(0.23, 1, 0.32, 1)'

/**
 * When the selected day changes, the day columns arrive from the side the day moved to: 12 px and a fade, 200 ms,
 * so stepping forward reads as time moving left under the fixed frame. Only after a click (a held arrow key would
 * replay it on every step); with reduced motion only the fade, 150 ms. WAAPI on transform and opacity, so it runs off
 * the main thread while the new day renders, and a new change cancels a running one.
 */
function useColumnShift(root: RefObject<HTMLDivElement | null>, day: string, source: RefObject<DaySource>) {
  const prev = useRef(day)
  useLayoutEffect(() => {
    const from = prev.current
    prev.current = day
    const el = root.current
    if (from === day || !el || source.current === 'key' || typeof el.animate !== 'function') return
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const dx = day > from ? 12 : -12
    const frames = reduce
      ? [{ opacity: 0.35 }, { opacity: 1 }]
      : [
          { opacity: 0.35, transform: `translateX(${dx}px)` },
          { opacity: 1, transform: 'none' },
        ]
    for (const cell of Array.from(el.querySelectorAll<HTMLElement>('[data-day-cell]'))) {
      for (const a of cell.getAnimations()) a.cancel()
      cell.animate(frames, { duration: reduce ? 150 : 200, easing: easeOut })
    }
  }, [root, day, source])
}

/**
 * The table from the assignment's Word: machines down, Datum −2 … Datum +2 across. Each machine reads as one row of two
 * lines, the chosen indicator and under it, small and grey, the machine's operating time (Milan, 28. 11.: the blue
 * time band made it unclear which row was which). Hovering any of its cells highlights the machine's whole row. Rows sit on a 4 px grid: header 32,
 * machine 28 + 20, Celkem 32. The selected day is the middle column inside a black frame from the header's top to
 * Celkem's bottom; the frame never moves, the days move under it. A machine that did not run shows „–“; a day after
 * the data end stays empty and says so in its header. The other days' headers are buttons that select that day.
 */
export function MachineTable({ machines, models, days, metric, latest, onDay, source }: MachineTableProps) {
  const ref = useRef<HTMLDivElement>(null)
  const sel = days.findIndex((d) => d.offset === 0)
  useColumnShift(ref, days[sel]?.day ?? '', source)
  const countRow = (i: number) => 2 + i * 2
  const totalRow = 2 + machines.length * 2
  const noData = (d: WindowDay) => d.day > latest
  const value = (d: DayData, m: string) => (isActive(d.cells.get(m)) ? valueOf(d.cells.get(m), metric.code) : 0)
  const total = (d: DayData) => machines.reduce((a, m) => a + value(d, m), 0)
  const rank = levelScale(days.filter((d) => !noData(d)).flatMap((d) => machines.map((m) => value(d, m))))
  const [hover, setHover] = useState<string | null>(null)

  return (
    <div className="-mx-1 overflow-x-auto px-1 pb-1">
      <div
        ref={ref}
        role="table"
        aria-label={`${metricLong(metric)} a provozní doba podle přístroje, ${dayShort(days[0].day)} až ${dayShort(days[days.length - 1].day)}`}
        // clip, so the 12 px column slide never spills over the edge and flashes a horizontal scrollbar
        className="relative grid min-w-[37rem] overflow-x-clip"
        onPointerLeave={() => setHover(null)}
        style={{
          gridTemplateColumns: `minmax(5rem, 0.6fr) repeat(${days.length}, minmax(6.5rem, 1fr))`,
          gridTemplateRows: `32px repeat(${machines.length}, 28px 20px) 32px`,
        }}
      >
        {/* the hovered machine: both of its lines and its name on one quiet band, so the eye keeps the row */}
        {machines.map((m, i) => (
          <div
            key={m}
            aria-hidden
            className={cn(
              'pointer-events-none -mx-1 rounded-sm transition-colors duration-100 ease-out motion-reduce:transition-none',
              hover === m ? 'bg-subtle' : 'bg-transparent',
            )}
            style={{ gridColumn: '1 / -1', gridRow: `${countRow(i)} / span 2` }}
          />
        ))}
        {/* hairlines under the header and every machine; a darker one above Celkem */}
        <div aria-hidden className="pointer-events-none border-b border-line" style={{ gridColumn: '1 / -1', gridRow: 1 }} />
        {machines.map((m, i) => (
          <div
            key={m}
            aria-hidden
            className={cn('pointer-events-none border-b', i === machines.length - 1 ? 'border-line-strong' : 'border-line')}
            style={{ gridColumn: '1 / -1', gridRow: countRow(i) + 1 }}
          />
        ))}

        <div role="row" className="contents">
          {/* same size as the dates, so the label and the dates share one baseline */}
          <span role="columnheader" className="relative flex items-center text-small font-medium text-muted" style={{ gridColumn: 1, gridRow: 1 }}>
            Přístroj
          </span>
          {days.map((d, i) => (
            <div key={d.day} role="columnheader" aria-current={d.offset === 0 ? 'date' : undefined} className="relative flex items-center px-1" style={{ gridColumn: i + 2, gridRow: 1 }}>
              <DayHeader day={d} noData={noData(d)} onDay={onDay} />
            </div>
          ))}
        </div>

        {machines.map((m, r) => (
          <MachineRows key={m} machine={m} model={models?.get(m)} row={countRow(r)} days={days} metric={metric} noData={noData} rank={rank} onHover={setHover} />
        ))}

        <div role="row" className="contents">
          <span role="rowheader" className="relative flex items-center text-small font-semibold text-ink" style={{ gridColumn: 1, gridRow: totalRow }}>
            Celkem
          </span>
          {days.map((d, i) => (
            <span
              key={d.day}
              role="cell"
              data-day-cell=""
              className="relative flex items-center justify-center text-body font-semibold text-ink tabular-nums"
              style={{ gridColumn: i + 2, gridRow: totalRow }}
            >
              {d.empty ? '' : num(total(d))}
            </span>
          ))}
        </div>

        {/* the selected day: a black frame on the header's top edge and Celkem's bottom edge, above the bands */}
        {sel >= 0 && <div aria-hidden className="pointer-events-none relative rounded-md border-2 border-ink" style={{ gridColumn: sel + 2, gridRow: '1 / -1' }} />}
      </div>
    </div>
  )
}

/**
 * One machine: the indicator row and the operating-time row under it. The name sits on the count's line and the model
 * on the time's line, so both columns share baselines.
 */
function MachineRows({
  machine,
  model,
  row,
  days,
  metric,
  noData,
  rank,
  onHover,
}: {
  machine: string
  model?: string
  row: number
  days: WindowDay[]
  metric: Metric
  noData: (d: WindowDay) => boolean
  rank: (v: number) => number
  onHover: (machine: string) => void
}) {
  const enter = () => onHover(machine)
  return (
    <>
      <div role="row" className="contents">
        <span role="rowheader" onPointerEnter={enter} className="relative flex items-center text-small font-semibold text-ink" style={{ gridColumn: 1, gridRow: row }}>
          {machine}
          <span className="sr-only">, {metricTab(metric)}</span>
        </span>
        {days.map((d, i) => {
          const cell = d.cells.get(machine)
          const v = valueOf(cell, metric.code)
          const r = rank(v)
          return (
            <span key={d.day} role="cell" data-day-cell="" onPointerEnter={enter} className="relative flex flex-col items-center justify-center tabular-nums" style={{ gridColumn: i + 2, gridRow: row }}>
              {noData(d) ? (
                <span className="sr-only">bez dat</span>
              ) : isActive(cell) ? (
                <span
                  className={cn(
                    'inline-flex h-6 min-w-9 items-center justify-center rounded-sm px-1.5 text-h3',
                    v === 0 ? 'font-medium text-muted' : 'font-semibold text-ink',
                    r >= 0 && LEVEL_BG[r],
                  )}
                >
                  {num(v)}
                </span>
              ) : (
                <span className="text-h3 text-muted" aria-label="neozařoval">
                  –
                </span>
              )}
            </span>
          )
        })}
      </div>
      <div role="row" className="contents">
        <span role="rowheader" onPointerEnter={enter} className="relative flex items-center text-caption text-muted" style={{ gridColumn: 1, gridRow: row + 1 }}>
          <span className="sr-only">{machine}, provozní doba</span>
          <span aria-hidden>{model}</span>
        </span>
        {days.map((d, i) => {
          const cell = d.cells.get(machine)
          return (
            <span
              key={d.day}
              role="cell"
              data-day-cell=""
              onPointerEnter={enter}
              className="relative flex items-start justify-center text-caption whitespace-nowrap text-muted tabular-nums"
              style={{ gridColumn: i + 2, gridRow: row + 1 }}
            >
              {!noData(d) && isActive(cell) ? formatOperating(cell!) : null}
            </span>
          )
        })}
      </div>
    </>
  )
}

/** „pá 27. 11.“: the selected day in semibold inside the frame; the others are buttons that select their day. */
function DayHeader({ day, noData, onDay }: { day: WindowDay; noData: boolean; onDay: (day: string) => void }) {
  const label = dayShort(day.day)
  const box = 'flex h-6 w-full items-center justify-center rounded-sm px-2 text-small whitespace-nowrap tabular-nums'
  if (day.offset === 0)
    return (
      <span data-day-cell="" className={cn(box, 'font-semibold text-ink')}>
        {label}
        <span className="sr-only">, vybraný den</span>
      </span>
    )
  return (
    <UiButton
      data-day-cell=""
      aria-label={noData ? `${label}, bez dat` : `Vybrat ${label}`}
      disabled={noData}
      onClick={() => onDay(day.day)}
      className={cn(
        box,
        'cursor-pointer border-0 bg-transparent font-medium text-ink-2 transition-colors duration-150 ease-out hover:bg-ink/[0.05] motion-reduce:transition-none',
        'data-disabled:cursor-default data-disabled:text-muted data-disabled:hover:bg-transparent',
        'outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ink',
      )}
    >
      {label}
      {noData && <span className="ml-1 text-caption font-normal">· bez dat</span>}
    </UiButton>
  )
}

/**
 * The key beside the title: what the big number is, what the small grey time under it is, and „–“ for a machine that
 * did not run that day. The grey pills behind high counts explain themselves and have no key (Milan, 28. 11.).
 */
export function TableKey() {
  return (
    <ul className="m-0 flex list-none flex-wrap items-center gap-x-5 gap-y-1 p-0 text-caption whitespace-nowrap text-ink-2">
      <li className="text-small font-semibold text-ink">Počet pacientů</li>
      <li className="text-muted">pod ním provozní doba (první – poslední ozáření)</li>
      <li className="inline-flex items-center gap-1.5">
        <span aria-hidden className="text-h3 leading-none text-muted">
          –
        </span>
        neozařoval
      </li>
    </ul>
  )
}
