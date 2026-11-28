import { Button as UiButton } from '@ui-sdk/react/button'
import { useLayoutEffect, useRef, type RefObject } from 'react'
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

const easeOut = 'cubic-bezier(0.23, 1, 0.32, 1)'

/**
 * When the selected day changes, the day columns arrive from the side the day moved to: 12 px and a fade, 200 ms,
 * so stepping forward reads as time moving left under the fixed selected column. Only after a click (a held arrow
 * key would replay it on every step); with reduced motion only the fade, 150 ms. WAAPI on transform and opacity, so
 * it runs off the main thread while the new day renders, and a new change cancels a running one.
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
 * The table from the assignment's Word: machines down, Datum −2 … Datum +2 across, and per machine the chosen
 * indicator (semibold) over the machine's operating time (small, muted): no bands, the weight alone tells them apart. The selected day is the middle column, softly tinted with its date in
 * a black pill; it never moves, the days move under it. A machine that did not run shows „–“; a day after the data
 * end stays empty and says so in its header. The other days' headers are buttons that select that day.
 */
export function MachineTable({ machines, models, days, metric, latest, onDay, source }: MachineTableProps) {
  const ref = useRef<HTMLDivElement>(null)
  const sel = days.findIndex((d) => d.offset === 0)
  useColumnShift(ref, days[sel]?.day ?? '', source)
  const countRow = (i: number) => 2 + i * 2
  const totalRow = 2 + machines.length * 2
  const total = (d: DayData) => machines.reduce((a, m) => a + (isActive(d.cells.get(m)) ? valueOf(d.cells.get(m), metric.code) : 0), 0)
  const noData = (d: WindowDay) => d.day > latest

  return (
    <div className="-mx-1 overflow-x-auto px-1 pb-1">
      <div
        ref={ref}
        role="table"
        aria-label={`${metricLong(metric)} a provozní doba podle přístroje, ${dayShort(days[0].day)} až ${dayShort(days[days.length - 1].day)}`}
        // clip, so the 12 px column slide never spills over the edge and flashes a horizontal scrollbar
        className="relative grid min-w-[37rem] overflow-x-clip"
        style={{
          gridTemplateColumns: `minmax(5.5rem, 0.6fr) repeat(${days.length}, minmax(6.5rem, 1fr))`,
          gridTemplateRows: `auto repeat(${machines.length}, 28px 20px) auto`,
        }}
      >
        {/* the selected day: a soft tint with a hairline ring from the header to the total, under the text */}
        {sel >= 0 && (
          <div aria-hidden className="pointer-events-none rounded-md bg-ink/[0.035] ring-1 ring-line ring-inset" style={{ gridColumn: sel + 2, gridRow: '1 / -1' }} />
        )}
        {/* hairlines under the header and every machine; a darker rule above Celkem */}
        <div aria-hidden className="pointer-events-none border-b border-line" style={{ gridColumn: '1 / -1', gridRow: 1 }} />
        {machines.map((m, i) => (
          <div
            key={m}
            aria-hidden
            className={cn('pointer-events-none border-b', i === machines.length - 1 ? 'border-line-strong' : 'border-line')}
            style={{ gridColumn: '1 / -1', gridRow: `${countRow(i)} / span 2` }}
          />
        ))}

        <div role="row" className="contents">
          <span role="columnheader" className="relative self-center text-label font-medium text-muted uppercase" style={{ gridColumn: 1, gridRow: 1 }}>
            Přístroj
          </span>
          {days.map((d, i) => (
            <div key={d.day} role="columnheader" aria-current={d.offset === 0 ? 'date' : undefined} className="relative flex justify-center p-1" style={{ gridColumn: i + 2, gridRow: 1 }}>
              <DayHeader day={d} noData={noData(d)} onDay={onDay} />
            </div>
          ))}
        </div>

        {machines.map((m, r) => (
          <MachineRows key={m} machine={m} model={models?.get(m)} row={countRow(r)} days={days} metric={metric} noData={noData} />
        ))}

        <div role="row" className="contents">
          <span role="rowheader" className="relative self-center text-body font-semibold text-ink" style={{ gridColumn: 1, gridRow: totalRow }}>
            Celkem
          </span>
          {days.map((d, i) => (
            <span
              key={d.day}
              role="cell"
              data-day-cell=""
              className="relative flex h-8 items-center justify-center text-body font-semibold text-ink tabular-nums"
              style={{ gridColumn: i + 2, gridRow: totalRow }}
            >
              {d.empty ? '' : num(total(d))}
            </span>
          ))}
        </div>
      </div>
    </div>
  )
}

/** One machine: the indicator over the operating time. The name (and the model under it) spans both rows. */
function MachineRows({
  machine,
  model,
  row,
  days,
  metric,
  noData,
}: {
  machine: string
  model?: string
  row: number
  days: WindowDay[]
  metric: Metric
  noData: (d: WindowDay) => boolean
}) {
  return (
    <>
      <div role="row" className="contents">
        <span role="rowheader" className="relative flex flex-col justify-center" style={{ gridColumn: 1, gridRow: `${row} / span 2` }}>
          <span className="text-body font-semibold text-ink">{machine}</span>
          {model && <span className="text-caption text-muted">{model}</span>}
          <span className="sr-only">, {metricTab(metric)}</span>
        </span>
        {days.map((d, i) => {
          const cell = d.cells.get(machine)
          const v = valueOf(cell, metric.code)
          return (
            <span
              key={d.day}
              role="cell"
              data-day-cell=""
              className="relative flex flex-col items-center justify-end tabular-nums"
              style={{ gridColumn: i + 2, gridRow: row }}
            >
              {noData(d) ? (
                <span className="sr-only">bez dat</span>
              ) : isActive(cell) ? (
                <span className={cn('text-h3', v === 0 ? 'font-medium text-muted' : 'font-semibold text-ink')}>{num(v)}</span>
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
        <span role="rowheader" className="sr-only">
          {machine}, provozní doba
        </span>
        {days.map((d, i) => {
          const cell = d.cells.get(machine)
          return (
            <span
              key={d.day}
              role="cell"
              data-day-cell=""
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

/** „pá 27. 11.“; the selected day in a black pill. The others are buttons that select their day; after the data end „bez dat“. */
function DayHeader({ day, noData, onDay }: { day: WindowDay; noData: boolean; onDay: (day: string) => void }) {
  const label = dayShort(day.day)
  // 6 px radius inside the column's 10 px with a 4 px inset: concentric
  const box = 'inline-flex h-6 items-center justify-center rounded-sm px-2 text-small whitespace-nowrap tabular-nums'
  if (day.offset === 0)
    return (
      <span data-day-cell="" className={cn(box, 'bg-action font-semibold text-on-strong')}>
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
        'w-full cursor-pointer border-0 bg-transparent text-ink-2 transition-colors duration-150 ease-out hover:bg-ink/[0.05] motion-reduce:transition-none',
        'data-disabled:cursor-default data-disabled:text-muted data-disabled:hover:bg-transparent',
        'outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ink',
      )}
    >
      {noData ? (
        <>
          {label}
          <span className="ml-1 text-caption">· bez dat</span>
        </>
      ) : (
        label
      )}
    </UiButton>
  )
}

/**
 * The key beside the title. The two samples wear the cell's own styles (the semibold count, the muted time under it)
 * rather than made-up numbers; „–“ is a machine that did not run that day.
 */
export function TableKey() {
  return (
    <ul className="m-0 flex list-none flex-wrap items-center gap-x-5 gap-y-1.5 p-0 text-caption whitespace-nowrap">
      <li className="text-small font-semibold text-ink">Počet pacientů</li>
      <li className="text-muted">Provozní doba (první – poslední ozáření)</li>
      <li className="inline-flex items-center gap-1.5 text-muted">
        <span aria-hidden className="text-h3 leading-none">
          –
        </span>
        neozařoval
      </li>
    </ul>
  )
}
