import { Button as UiButton } from '@ui-sdk/react/button'
import { useState } from 'react'
import { ChartTooltip, type TooltipRow } from '../../components/charts/ChartTooltip'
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

export type MachineTableProps = {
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

/** The chosen indicator in the cell; hours carry their unit, counts are bare (the card subtitle names them). */
const cellValue = (v: number, metric: Metric) => (metric.code === 'operatingHours' ? `${num(v)} h` : num(v))

/**
 * The assignment's table „Provoz ozařovacích přístrojů“: machines × Datum −2 … Datum +2 around the selected day.
 * A plain table, one encoding: the number. Counts are right-aligned in tabular figures with the operating time under
 * them in muted text; rows are split by hairlines, and the selected day is the one tinted column. Each cell is a
 * button that selects its day and machine. A machine that did not run while others did shows „–“; a day without any
 * activity says „Bez dat“ once across the column.
 */
export function MachineTable({ machines, days, metric, focus, onPick }: MachineTableProps) {
  const { ref, width } = useElementWidth<HTMLDivElement>()
  const [hover, setHover] = useState<Hover | null>(null)
  const unit = unitShort(metric)
  const cols = `4.5rem repeat(${days.length}, minmax(6rem, 1fr)) minmax(5.5rem, 0.8fr)`
  const rowTotal = (m: string) => days.reduce((a, d) => a + (isActive(d.cells.get(m)) ? valueOf(d.cells.get(m), metric.code) : 0), 0)
  const dayTotal = (d: DayData) => machines.reduce((a, m) => a + (isActive(d.cells.get(m)) ? valueOf(d.cells.get(m), metric.code) : 0), 0)
  const selIndex = days.findIndex((d) => d.offset === 0)
  const selectedDay = days[selIndex]?.day
  const totalRow = machines.length + 2
  const lastCol = days.length + 2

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
          { kind: 'square', color: 'var(--color-ink)', label: m, value: num(v), unit },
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
          className="relative grid min-w-[40rem]"
          style={{ gridTemplateColumns: cols, gridTemplateRows: `auto repeat(${machines.length}, 3.25rem) auto` }}
        >
          {/* the selected day: one soft brand column from the header to the total, the same orange as the trend's marker */}
          {selIndex >= 0 && (
            <div
              aria-hidden
              className="pointer-events-none rounded-sm bg-brand-bg"
              style={{ gridColumn: selIndex + 2, gridRow: `1 / span ${totalRow}` }}
            />
          )}
          {/* hairlines under the header and every machine row, drawn across the whole width */}
          {Array.from({ length: machines.length + 1 }, (_, r) => (
            <div
              key={r}
              aria-hidden
              className={cn('pointer-events-none border-b', r === machines.length ? 'border-line-strong' : 'border-line')}
              style={{ gridColumn: '1 / -1', gridRow: r + 1 }}
            />
          ))}

          <span className="relative self-end pb-2 text-label font-medium text-muted uppercase" style={{ gridColumn: 1, gridRow: 1 }}>
            Přístroj
          </span>
          {days.map((d, i) => (
            <span key={d.day} className="relative flex flex-col items-end self-end px-3 pt-2 pb-2 text-right" style={{ gridColumn: i + 2, gridRow: 1 }}>
              <span className={cn('text-small tabular-nums', d.offset === 0 ? 'font-semibold text-ink' : 'text-ink-2')}>{dayShort(d.day)}</span>
              <span className={cn('text-caption', d.offset === 0 ? 'font-medium text-ink-2' : 'text-muted')}>{offsetCaption(d.offset)}</span>
            </span>
          ))}
          <span className="relative self-end pb-2 text-right text-label font-medium text-muted uppercase" style={{ gridColumn: lastCol, gridRow: 1 }}>
            Za 5 dní
          </span>

          {machines.map((m, r) => (
            <div key={m} className="contents">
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
                const picked = d.day === selectedDay && focus === m
                const sub = active ? subline(cell, metric) : null
                return (
                  <UiButton
                    key={d.day}
                    aria-label={`${m}, ${dayShort(d.day)} (${offsetCaption(d.offset)}): ${active ? `${num(v)} ${unit}${sub ? `, ${sub}` : ''}` : 'bez provozu'}`}
                    aria-pressed={picked}
                    data-no-press=""
                    onClick={() => onPick(d.day, m)}
                    onPointerEnter={(e) => show(e.currentTarget, d, m)}
                    onFocus={(e) => show(e.currentTarget, d, m)}
                    onBlur={() => setHover(null)}
                    className={cn(
                      // 1 px short of the row so the hairline under it stays visible.
                      'relative mb-px flex min-w-0 cursor-pointer flex-col items-end justify-center rounded-sm px-3 text-right outline-none',
                      'transition-colors duration-150 ease-out hover:bg-ink/[0.04] motion-reduce:transition-none',
                      'focus-visible:ring-2 focus-visible:ring-ink focus-visible:ring-inset',
                      picked && 'ring-2 ring-ink ring-inset',
                    )}
                    style={{ gridColumn: i + 2, gridRow: r + 2 }}
                  >
                    <span
                      className={cn(
                        'text-body leading-5 tabular-nums',
                        !active ? 'text-muted' : d.offset === 0 || picked ? 'font-semibold text-ink' : 'font-medium text-ink',
                      )}
                    >
                      {active ? cellValue(v, metric) : '–'}
                    </span>
                    {sub && <span className="text-caption text-muted tabular-nums">{sub}</span>}
                  </UiButton>
                )
              })}
              <span
                className={cn('relative flex items-center justify-end text-body tabular-nums', focus === m ? 'font-semibold text-ink' : 'text-ink-2')}
                style={{ gridColumn: lastCol, gridRow: r + 2 }}
              >
                {cellValue(rowTotal(m), metric)}
              </span>
            </div>
          ))}

          {/* a day without any activity: one dashed block over the whole column, so it reads as the day, not one machine */}
          {days.map((d, i) =>
            d.empty ? (
              <div
                key={d.day}
                aria-label={`${dayShort(d.day)}: bez dat`}
                className="relative mx-1.5 my-1.5 flex items-center justify-center rounded-sm border border-dashed border-line-strong bg-surface text-caption text-muted"
                style={{ gridColumn: i + 2, gridRow: `2 / span ${machines.length}` }}
              >
                Bez dat
              </div>
            ) : null,
          )}

          <span className="relative pt-2.5 pb-1 text-small font-semibold text-ink" style={{ gridColumn: 1, gridRow: totalRow }}>
            Celkem
          </span>
          {days.map((d, i) => (
            <span
              key={d.day}
              className={cn('relative px-3 pt-2.5 pb-1 text-right text-body tabular-nums', d.offset === 0 ? 'font-semibold text-ink' : 'text-ink-2')}
              style={{ gridColumn: i + 2, gridRow: totalRow }}
            >
              {d.empty ? '' : cellValue(dayTotal(d), metric)}
            </span>
          ))}
          <span className="relative pt-2.5 pb-1 text-right text-body font-semibold text-ink tabular-nums" style={{ gridColumn: lastCol, gridRow: totalRow }}>
            {cellValue(
              machines.reduce((a, m) => a + rowTotal(m), 0),
              metric,
            )}
          </span>
        </div>
      </div>

      {hover && <ChartTooltip open x={hover.x} y={hover.y} containerWidth={width} title={hover.title} rows={hover.rows} footer={hover.footer} />}
    </div>
  )
}
