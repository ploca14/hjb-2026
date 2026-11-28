import { Button as UiButton } from '@ui-sdk/react/button'
import { useLayoutEffect, useRef, type RefObject } from 'react'
import { cn } from '../../lib/cn'
import type { DaySource } from './DayControl'
import { dayShort, formatOperating, isActive, metricLong, metricTab, num, offsetCaption, valueOf, type DayData, type Metric, type WindowDay } from './data'

export type MachineTableProps = {
  machines: string[]
  /** The five days Datum −2 … Datum +2, from `workdayWindow`. */
  days: WindowDay[]
  metric: Metric
  /** Last day with data; later days have no values and can't be selected. */
  latest: string
  onDay: (day: string) => void
  /** How the last day change was asked for; a key press doesn't slide the columns. */
  source: RefObject<DaySource>
}

/** Tint of the „Provozní doba“ sub-rows and of their key in the legend. */
const TIME_ROW_BG = 'bg-info-bg'

const easeOut = 'cubic-bezier(0.23, 1, 0.32, 1)'

/**
 * When the selected day changes, the day columns arrive from the side the day moved to: 12 px and a fade, 200 ms,
 * so stepping forward reads as time moving left under the fixed „Vybraný den“ frame. Only after a click (a held
 * arrow key would replay it on every step); with reduced motion only the fade, 150 ms. WAAPI on transform and
 * opacity, so it runs off the main thread while the new day renders, and a new change cancels a running one.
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
 * „Provoz ozařovacích přístrojů“ as in the assignment's Word: machines down, Datum −2 … Datum +2 across, and two
 * sub-rows per machine. The first is the chosen indicator (16 px semibold), the second, on a light blue band, the
 * machine's operating time. The selected day is the middle column inside a black frame; the frame never moves, the
 * days move under it. A machine that did not run shows „–“; a day after the data end stays empty and says so in its
 * header. The other days' headers are buttons that select that day.
 */
export function MachineTable({ machines, days, metric, latest, onDay, source }: MachineTableProps) {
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
          gridTemplateColumns: `minmax(4.5rem, 0.6fr) repeat(${days.length}, minmax(6.5rem, 1fr))`,
          gridTemplateRows: `auto repeat(${machines.length}, 26px 22px) auto`,
        }}
      >
        {/* the operating-time sub-rows: one light blue band per machine under the day columns */}
        {machines.map((m, i) => (
          <div key={m} aria-hidden className={cn('pointer-events-none', TIME_ROW_BG)} style={{ gridColumn: '2 / -1', gridRow: countRow(i) + 1 }} />
        ))}
        {/* hairlines under the header and every machine */}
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
          <span role="columnheader" className="relative self-end pb-2 text-label font-medium text-muted uppercase" style={{ gridColumn: 1, gridRow: 1 }}>
            Přístroj
          </span>
          {days.map((d, i) => (
            <div key={d.day} role="columnheader" aria-current={d.offset === 0 ? 'date' : undefined} className="relative px-1 pt-0.5 pb-1" style={{ gridColumn: i + 2, gridRow: 1 }}>
              <DayHeader day={d} noData={noData(d)} onDay={onDay} />
            </div>
          ))}
        </div>

        {machines.map((m, r) => (
          <MachineRows key={m} machine={m} row={countRow(r)} days={days} metric={metric} noData={noData} />
        ))}

        <div role="row" className="contents">
          <span role="rowheader" className="relative self-center text-small font-medium text-ink-2" style={{ gridColumn: 1, gridRow: totalRow }}>
            Celkem
          </span>
          {days.map((d, i) => (
            <span
              key={d.day}
              role="cell"
              data-day-cell=""
              className={cn('relative flex h-7 items-center justify-center text-body tabular-nums', d.offset === 0 ? 'font-semibold text-ink' : 'font-medium text-ink-2')}
              style={{ gridColumn: i + 2, gridRow: totalRow }}
            >
              {d.empty ? '' : num(total(d))}
            </span>
          ))}
        </div>

        {/* the selected day: a black frame from the header to the total, above the bands */}
        {sel >= 0 && <div aria-hidden className="pointer-events-none relative rounded-md border-2 border-ink" style={{ gridColumn: sel + 2, gridRow: '1 / -1' }} />}
      </div>
    </div>
  )
}

/** One machine: the indicator row and the operating-time row under it. The machine name spans both. */
function MachineRows({ machine, row, days, metric, noData }: { machine: string; row: number; days: WindowDay[]; metric: Metric; noData: (d: WindowDay) => boolean }) {
  return (
    <>
      <div role="row" className="contents">
        <span role="rowheader" className="relative flex items-center text-small font-semibold text-ink" style={{ gridColumn: 1, gridRow: `${row} / span 2` }}>
          {machine}
          <span className="sr-only">, {metricTab(metric)}</span>
        </span>
        {days.map((d, i) => {
          const cell = d.cells.get(machine)
          const v = valueOf(cell, metric.code)
          return (
            <span key={d.day} role="cell" data-day-cell="" className="relative flex items-center justify-center tabular-nums" style={{ gridColumn: i + 2, gridRow: row }}>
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
              className="relative flex items-center justify-center text-caption whitespace-nowrap text-ink-2 tabular-nums"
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

/** „pá 27. 11.“ over „Vybraný den“ / „−1 den“ / „bez dat“. The selected day is plain text; the others select their day. */
function DayHeader({ day, noData, onDay }: { day: WindowDay; noData: boolean; onDay: (day: string) => void }) {
  const selected = day.offset === 0
  const inner = (
    <>
      <span className={cn('text-small tabular-nums', selected ? 'font-semibold text-ink' : noData ? 'font-medium text-muted' : 'font-medium text-ink-2')}>
        {dayShort(day.day)}
      </span>
      <span className={cn('text-caption', selected ? 'font-semibold text-ink' : 'text-muted')}>{noData && !selected ? 'bez dat' : offsetCaption(day.offset)}</span>
    </>
  )
  const box = 'flex w-full flex-col items-center rounded-sm px-2 py-0.5 text-center'
  if (selected)
    return (
      <div data-day-cell="" className={box}>
        {inner}
      </div>
    )
  return (
    <UiButton
      data-day-cell=""
      aria-label={noData ? `${dayShort(day.day)}, bez dat` : `Vybrat ${dayShort(day.day)}`}
      disabled={noData}
      onClick={() => onDay(day.day)}
      className={cn(
        box,
        'cursor-pointer border-0 bg-transparent transition-colors duration-150 ease-out hover:bg-ink/[0.05] motion-reduce:transition-none',
        'data-disabled:cursor-default data-disabled:hover:bg-transparent',
        'outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ink',
      )}
    >
      {inner}
    </UiButton>
  )
}

/**
 * The colour key, at the top right of the table: each sample looks like the cell it names (a semibold number on
 * white, a time on the blue band); „–“ is a machine that did not run that day.
 */
export function TableKey({ metric }: { metric: Metric }) {
  return (
    <ul className="m-0 flex list-none flex-wrap items-center gap-x-5 gap-y-1.5 p-0 text-caption whitespace-nowrap text-ink-2">
      <li className="inline-flex items-center gap-2">
        <span aria-hidden className="inline-flex h-[22px] min-w-8 items-center justify-center rounded-sm border border-line px-1.5 text-small font-semibold text-ink tabular-nums">
          52
        </span>
        {metricLong(metric)}
      </li>
      <li className="inline-flex items-center gap-2">
        <span aria-hidden className={cn('inline-flex h-[22px] items-center rounded-sm px-2 text-caption text-ink-2 tabular-nums', TIME_ROW_BG)}>
          7:00 – 18:53
        </span>
        Provozní doba přístroje
      </li>
      <li className="inline-flex items-center gap-2">
        <span aria-hidden className="text-h3 leading-none text-muted">
          –
        </span>
        neozařoval
      </li>
    </ul>
  )
}
