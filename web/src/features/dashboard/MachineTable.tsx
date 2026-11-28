import { Button as UiButton } from '@ui-sdk/react/button'
import { cn } from '../../lib/cn'
import { dayShort, formatOperating, isActive, metricLong, num, offsetCaption, valueOf, type DayData, type Metric, type WindowDay } from './data'

export type MachineTableProps = {
  machines: string[]
  /** The five days Datum −2 … Datum +2, from `workdayWindow`. */
  days: WindowDay[]
  metric: Metric
  /** Last day with data; later days can't be selected. */
  latest: string
  onDay: (day: string) => void
}

const ROW_H = '3.5rem'

/**
 * The assignment's table „Provoz ozařovacích přístrojů“: machines × Datum −2 … Datum +2 around the selected day.
 * Every cell has two lines, both right-aligned in tabular figures: the indicator (16 px semibold; a zero is muted so
 * the non-zero days stand out) and under it the machine's operating time (12 px muted). Typography alone tells the
 * two apart, the legend under the table names them. The selected day is the one tinted column. A machine that did
 * not run shows „–“; a day without any activity is one dashed „Bez dat“ block over the column. The other days'
 * headers are buttons that select that day.
 */
export function MachineTable({ machines, days, metric, latest, onDay }: MachineTableProps) {
  const sel = days.findIndex((d) => d.offset === 0)
  const totalRow = machines.length + 2
  const total = (d: DayData) => machines.reduce((a, m) => a + (isActive(d.cells.get(m)) ? valueOf(d.cells.get(m), metric.code) : 0), 0)

  return (
    <div className="-mx-1 overflow-x-auto px-1">
      <div
        role="table"
        aria-label={`${metricLong(metric)} a provozní doba podle přístroje, ${dayShort(days[0].day)} až ${dayShort(days[days.length - 1].day)}`}
        className="relative grid min-w-[36rem]"
        style={{
          gridTemplateColumns: `minmax(3.5rem, 0.6fr) repeat(${days.length}, minmax(6rem, 1fr))`,
          gridTemplateRows: `auto repeat(${machines.length}, ${ROW_H}) auto`,
        }}
      >
        {/* the selected day: one soft brand column from the header to the total */}
        {sel >= 0 && <div aria-hidden className="pointer-events-none rounded-sm bg-brand-bg" style={{ gridColumn: sel + 2, gridRow: `1 / span ${totalRow}` }} />}
        {/* hairlines under the header and every machine row */}
        {Array.from({ length: machines.length + 1 }, (_, r) => (
          <div
            key={r}
            aria-hidden
            className={cn('pointer-events-none border-b', r === machines.length ? 'border-line-strong' : 'border-line')}
            style={{ gridColumn: '1 / -1', gridRow: r + 1 }}
          />
        ))}

        <div role="row" className="contents">
          <span role="columnheader" className="relative self-end pb-2 text-label font-medium text-muted uppercase" style={{ gridColumn: 1, gridRow: 1 }}>
            Přístroj
          </span>
          {days.map((d, i) => (
            <div key={d.day} role="columnheader" aria-current={d.offset === 0 ? 'date' : undefined} className="relative p-1" style={{ gridColumn: i + 2, gridRow: 1 }}>
              <DayHeader day={d} disabled={d.day > latest} onDay={onDay} />
            </div>
          ))}
        </div>

        {machines.map((m, r) => (
          <div key={m} role="row" className="contents">
            <span role="rowheader" className="relative flex items-center text-body font-medium text-ink" style={{ gridColumn: 1, gridRow: r + 2 }}>
              {m}
            </span>
            {days.map((d, i) => {
              const cell = d.cells.get(m)
              const ran = isActive(cell)
              const v = valueOf(cell, metric.code)
              return (
                <span
                  key={d.day}
                  role="cell"
                  className="relative flex flex-col items-end justify-center px-3 text-right tabular-nums"
                  style={{ gridColumn: i + 2, gridRow: r + 2 }}
                >
                  {d.empty ? (
                    <span className="sr-only">bez dat</span>
                  ) : ran ? (
                    <>
                      <span className={cn('text-h3', v === 0 ? 'font-medium text-muted' : 'font-semibold text-ink')}>{num(v)}</span>
                      <span className="text-caption text-muted">{formatOperating(cell!)}</span>
                    </>
                  ) : (
                    <span className="text-h3 text-muted" aria-label="neozařoval">
                      –
                    </span>
                  )}
                </span>
              )
            })}
          </div>
        ))}

        {/* a day without any activity: one dashed block over the whole column, so it reads as the day, not one machine */}
        {days.map((d, i) =>
          d.empty ? (
            <div
              key={d.day}
              aria-hidden
              className={cn(
                // the column's own fill, so the row hairlines don't run through the block
                'relative mx-1.5 my-1.5 flex items-center justify-center rounded-sm border border-dashed border-line-strong text-caption text-muted',
                d.offset === 0 ? 'bg-brand-bg' : 'bg-surface',
              )}
              style={{ gridColumn: i + 2, gridRow: `2 / span ${machines.length}` }}
            >
              Bez dat
            </div>
          ) : null,
        )}

        <div role="row" className="contents">
          <span role="rowheader" className="relative pt-2.5 pb-1 text-small font-medium text-ink-2" style={{ gridColumn: 1, gridRow: totalRow }}>
            Celkem
          </span>
          {days.map((d, i) => (
            <span
              key={d.day}
              role="cell"
              className={cn('relative px-3 pt-2.5 pb-1 text-right text-body tabular-nums', d.offset === 0 ? 'font-semibold text-ink' : 'font-medium text-ink-2')}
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

/** „st 2. 12.“ over „−2 dny“. The selected day is plain text; the others select their day. */
function DayHeader({ day, disabled, onDay }: { day: WindowDay; disabled: boolean; onDay: (day: string) => void }) {
  const inner = (
    <>
      <span className={cn('text-small tabular-nums', day.offset === 0 ? 'font-semibold text-ink' : 'font-medium text-ink-2')}>{dayShort(day.day)}</span>
      <span className={cn('text-caption', day.offset === 0 ? 'font-medium text-ink-2' : 'text-muted')}>{offsetCaption(day.offset)}</span>
    </>
  )
  // Only the other days are buttons, and they sit outside the tinted column, so their 6 px hover fill nests in nothing.
  const box = 'flex w-full flex-col items-end rounded-sm px-2 py-1.5 text-right'
  if (day.offset === 0) return <div className={box}>{inner}</div>
  return (
    <UiButton
      aria-label={`Vybrat ${dayShort(day.day)}`}
      disabled={disabled}
      onClick={() => onDay(day.day)}
      className={cn(
        box,
        'cursor-pointer border-0 bg-transparent hover:bg-ink/[0.04] data-disabled:cursor-default data-disabled:hover:bg-transparent',
        'outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ink',
      )}
    >
      {inner}
    </UiButton>
  )
}

/**
 * The key under the table, in the cells' own typography (no colour fills): a semibold number is the indicator, the
 * small muted line under it the operating time, „–“ a machine that did not run.
 */
export function TableLegend({ metric, timeRange }: { metric: Metric; timeRange: boolean }) {
  return (
    <ul className="m-0 flex list-none flex-wrap items-center gap-x-6 gap-y-1 border-t border-line px-5 py-3 text-caption text-ink-2">
      <li className="inline-flex items-baseline gap-2">
        <span aria-hidden className="text-h3 leading-none font-semibold text-ink tabular-nums">
          12
        </span>
        {metricLong(metric)}
      </li>
      <li className="inline-flex items-baseline gap-2">
        <span aria-hidden className="text-muted tabular-nums">
          {timeRange ? '7:00–18:53' : '12,8 h'}
        </span>
        {timeRange ? 'Provozní doba přístroje (první–poslední aktivita)' : 'Provozní doba přístroje (hodiny od první do poslední aktivity)'}
      </li>
      <li className="inline-flex items-baseline gap-2">
        <span aria-hidden className="text-h3 leading-none text-muted">
          –
        </span>
        Přístroj ten den neozařoval
      </li>
    </ul>
  )
}
