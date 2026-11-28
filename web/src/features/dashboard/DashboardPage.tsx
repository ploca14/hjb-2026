import { Activity } from 'lucide-react'
import { useState } from 'react'
import { ChartCard } from '../../components/charts/ChartCard'
import { LineChart, type LinePoint, type LineSeries } from '../../components/charts/LineChart'
import { PageHeader } from '../../components/shell/PageHeader'
import { FilterChips } from '../../components/ui/FilterChips'
import { SegmentedControl } from '../../components/ui/SegmentedControl'
import { formatDate, formatDateShort } from '../../ui/format'
import { BlockSkeleton, EmptyState, ErrorNotice } from '../admin/pageKit'
import {
  METRIC_HINTS,
  METRIC_SHORT,
  WEEKDAY_LONG,
  activeCount,
  dayLong,
  dayShort,
  dayTotal,
  isActive,
  isWeekend,
  metricLong,
  niceScale,
  num,
  signed,
  sortMetrics,
  trendDays,
  unitShort,
  useMachineRange,
  valueOf,
  weekdayOf,
  workdayWindow,
  type DayData,
  type Metric,
  type Range,
} from './data'
import { DateStepper } from './DateStepper'
import { MachineBars, REMAINING_FILL, showsProgress } from './MachineBars'
import { HeatLegend, MachineHeatmap } from './MachineHeatmap'

const ALL = 'all'

/**
 * Provoz LU1–LU5: one selected day (DateStepper), one indicator (chips) and optionally one machine. Three views of
 * the same ARIA PatientActivity numbers: the assignment's table „Provoz ozařovacích přístrojů“ (machines × Datum −2 …
 * Datum +2 around the selected day), the trend over four weeks, and the machines on the selected day.
 */
export function DashboardPage() {
  const [date, setDate] = useState<string | undefined>()
  const [metricCode, setMetricCode] = useState<string | null>(null)
  const [focus, setFocus] = useState<string | null>(null)
  const { range, anchor, error, loading, fetching } = useMachineRange(date)
  const metrics = range ? sortMetrics(range.metrics) : []
  const metric = metrics.find((x) => x.code === metricCode) ?? metrics[0]
  const selected = anchor && range ? range.days.find((d) => d.day === anchor) : undefined
  const progress = !!range && !!metric && !!selected && !selected.empty && showsProgress(range.machines, selected, metric)

  return (
    <>
      <PageHeader
        title="Provoz LU1–LU5"
        subtitle={
          anchor
            ? `Vybráno: ${WEEKDAY_LONG[weekdayOf(anchor)]} ${formatDate(anchor)} · ${focus ?? 'všechny přístroje'}${metric ? ` · ${metricLong(metric).toLowerCase()}` : ''}`
            : 'Ozařovny podle aktivit z ARIA'
        }
        actions={anchor && <DateStepper value={anchor} onChange={setDate} max={range?.latest} />}
      />
      <div className="flex flex-col gap-5">
        {error && <ErrorNotice error={error} />}
        {loading && <DashboardSkeleton />}
        {range && !metric && <EmptyState icon={Activity} title="Žádné ukazatele" hint="Server nevrátil žádné ukazatele provozu." />}
        {range && metric && selected && (
          <>
            <Headline range={range} day={selected} metric={metric} focus={focus} />
            <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
              <div className="flex min-w-0 max-w-full items-center gap-3">
                <span aria-hidden className="text-label font-medium text-muted uppercase">
                  Ukazatel
                </span>
                <FilterChips
                label="Ukazatel"
                options={metrics.map((x) => ({
                  value: x.code,
                  label: METRIC_SHORT[x.code] ?? x.displayName,
                  count: Math.round(dayTotal(selected, x.code)),
                  hint: `${metricLong(x)}. ${METRIC_HINTS[x.code] ?? `Jednotka: ${x.unit}.`} Číslo = součet za ${dayShort(selected.day)}.`,
                }))}
                value={metric.code}
                onValueChange={setMetricCode}
                className="min-w-0"
              />
              </div>
              <div className="flex items-center gap-3">
                <span aria-hidden className="text-label font-medium text-muted uppercase">
                  Přístroj
                </span>
                <SegmentedControl
                label="Přístroj"
                size="md"
                options={[{ value: ALL, label: 'Všechny' }, ...range.machines.map((m) => ({ value: m, label: m }))]}
                value={focus ?? ALL}
                onValueChange={(v) => setFocus(v === ALL ? null : v)}
              />
              </div>
            </div>
            <WindowHeatmap
              range={range}
              metric={metric}
              selected={selected.day}
              focus={focus}
              stale={fetching}
              onPick={(day, machine) => {
                setDate(day)
                setFocus(machine)
              }}
            />
            <div className="grid gap-5 xl:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
              <Trend range={range} metric={metric} selected={selected.day} focus={focus} stale={fetching} />
              <ChartCard
                title={`${progress ? 'Průběh ozařování' : 'Přístroje'} · ${dayShort(selected.day)}`}
                subtitle={
                  progress
                    ? 'Odzářeno a zbývá pacientů na přístroj za vybraný den'
                    : `${METRIC_SHORT[metric.code] ?? metric.displayName} na přístroj za vybraný den`
                }
                hintLabel="Přístroje za vybraný den"
                hint={`Jeden pruh = jeden přístroj za vybraný den. ${progress ? 'Plná část jsou už odzáření pacienti, světlá část pacienti, kteří ten den ještě čekají. ' : ''}Čárkovaná čára je průměr přístrojů, které ten den ozařovaly; „bez provozu“ znamená, že přístroj neměl žádnou ozařovací aktivitu.`}
                legend={
                  selected.empty
                    ? undefined
                    : progress
                      ? [
                          { kind: 'square', color: 'var(--bar-soft)', label: 'Odzářeno pacientů' },
                          { kind: 'square', color: REMAINING_FILL, label: 'Zbývá pacientů' },
                          { kind: 'dash', color: 'var(--color-muted)', label: 'Průměr' },
                        ]
                      : [
                          { kind: 'square', color: focus ? 'var(--color-ink)' : 'var(--bar-soft)', label: focus ?? 'Přístroj' },
                          ...(focus ? [{ kind: 'square' as const, color: 'var(--color-line-strong)', label: 'Ostatní' }] : []),
                          { kind: 'dash', color: 'var(--color-muted)', label: 'Průměr' },
                        ]
                }
                stale={fetching}
              >
                {selected.empty ? (
                  <EmptyState
                    icon={Activity}
                    title={`${dayLong(selected.day)}: bez dat`}
                    hint={isWeekend(selected.day) ? 'O víkendu se neozařovalo.' : 'Žádný přístroj ten den neměl ozařovací aktivitu, nebo data z ARIA ještě nedorazila.'}
                  />
                ) : (
                  <MachineBars machines={range.machines} day={selected} metric={metric} focus={focus} />
                )}
              </ChartCard>
            </div>
            <p className="m-0 text-caption text-muted">
              Zdroj: PatientActivity z ARIA, zrušené termíny se nepočítají. Poslední den s daty: {dayShort(range.latest)} {range.latest.slice(0, 4)}.
            </p>
          </>
        )}
      </div>
    </>
  )
}

/** One sentence with the selected day's concrete numbers, then how it compares. No summary cards. */
function Headline({ range, day, metric, focus }: { range: Range; day: DayData; metric: Metric; focus: string | null }) {
  const unit = unitShort(metric)
  if (day.empty)
    return (
      <div>
        <p className="m-0 text-h2 font-semibold text-ink">{dayLong(day.day)}: žádná ozařovací aktivita.</p>
        <p className="m-0 mt-0.5 text-small text-muted">
          {isWeekend(day.day) ? 'Víkend.' : 'Data z ARIA pro tento den nejsou.'} Šipkami nebo kalendářem vyberte jiný den.
        </p>
      </div>
    )
  const total = dayTotal(day, metric.code)
  const n = activeCount(day)
  const per = range.machines.map((m) => ({ m, cell: day.cells.get(m) })).filter((x) => isActive(x.cell))
  const topValue = Math.max(0, ...per.map((x) => valueOf(x.cell, metric.code)))
  const leaders = per.filter((x) => valueOf(x.cell, metric.code) === topValue).map((x) => x.m)
  const prev = [...range.days].reverse().find((d) => d.day < day.day && !d.empty)
  const delta = prev ? total - dayTotal(prev, metric.code) : null
  const focusCell = focus ? day.cells.get(focus) : undefined

  return (
    <div>
      <p className="m-0 text-h2 font-semibold text-ink">
        {dayLong(day.day)}: <span className="tabular-nums">{num(total)}</span> {metric.unit} na {n} {n === 1 ? 'přístroji' : 'přístrojích'}
        {topValue > 0 && leaders.length < n && (
          <>
            , nejvíc {leaders.length > 1 ? `${leaders.slice(0, -1).join(', ')} a ${leaders[leaders.length - 1]}` : leaders[0]} (<span className="tabular-nums">{num(topValue)}</span>)
          </>
        )}
        .
      </p>
      <p className="m-0 mt-0.5 text-small text-muted">
        {delta != null && prev && (
          <>
            {delta === 0 ? 'Stejně jako' : `O ${num(Math.abs(delta))} ${delta > 0 ? 'víc' : 'méně'} než`} předchozí den s daty ({dayShort(prev.day)})
            {' · '}
          </>
        )}
        průměr <span className="font-medium text-ink tabular-nums">{num(n ? total / n : 0)}</span> {unit} na přístroj
        {focus && (
          <>
            {' · '}
            {focus}: {isActive(focusCell) ? <span className="font-medium text-ink tabular-nums">{num(valueOf(focusCell, metric.code))} {unit}</span> : 'bez provozu'}
          </>
        )}
      </p>
    </div>
  )
}

/** Workdays of the last four weeks: the all-machine total, or the chosen machine against the machines' average. */
function Trend({ range, metric, selected, focus, stale }: { range: Range; metric: Metric; selected: string; focus: string | null; stale: boolean }) {
  const span = trendDays(range, selected)
  const days = span.filter((d) => !isWeekend(d.day) || !d.empty || d.day === selected)
  const unit = unitShort(metric)
  const totals = days.map((d) => (d.empty ? null : dayTotal(d, metric.code)))
  const avgs = days.map((d) => (d.empty ? null : dayTotal(d, metric.code) / Math.max(1, activeCount(d))))
  const own = focus ? days.map((d) => (d.empty || !isActive(d.cells.get(focus)) ? null : valueOf(d.cells.get(focus), metric.code))) : []
  const series: LineSeries[] = focus
    ? [
        { id: focus, label: focus, values: own, color: 'var(--color-ink)', area: true },
        { id: 'avg', label: 'Průměr přístrojů', values: avgs, color: 'var(--color-muted)', dashed: true },
      ]
    : [{ id: 'total', label: 'LU1–LU5 celkem', values: totals, color: 'var(--color-ink)', area: true }]
  const points: LinePoint[] = days.map((d) => ({
    key: d.day,
    tick: weekdayOf(d.day) === 1 || d.day === selected ? dayShort(d.day) : null,
    title: dayLong(d.day),
  }))
  // Keep only Monday ticks that don't crowd the selected day's tick.
  const sel = days.findIndex((d) => d.day === selected)
  points.forEach((p, i) => {
    if (i !== sel && p.tick && sel >= 0 && Math.abs(i - sel) < 3) p.tick = null
  })
  const max = Math.max(0, ...series.flatMap((s) => s.values.map((v) => v ?? 0)))
  const hasData = max > 0 || series[0].values.some((v) => v != null)
  const from = span[0].day
  const to = span[span.length - 1].day

  return (
    <ChartCard
      title={focus ? `${METRIC_SHORT[metric.code] ?? metric.displayName} · ${focus} po dnech` : `${METRIC_SHORT[metric.code] ?? metric.displayName} po dnech`}
      subtitle={`${formatDateShort(from)}–${formatDateShort(to)} · pracovní dny · ${focus ? `${focus} proti průměru přístrojů` : 'součet LU1–LU5'}`}
      hintLabel="Vývoj po dnech"
      hint={`Každý bod je jeden den ze čtyř týdnů končících vybraným týdnem. ${focus ? `Plná čára je ${focus}, čárkovaná průměr přístrojů, které ten den ozařovaly.` : 'Hodnota je součet všech přístrojů.'} Prázdné víkendy jsou vynechané; den bez dat z ARIA přeruší čáru. Oranžový pruh je vybraný den.`}
      legend={series.length > 1 ? series.map((s) => ({ kind: s.dashed ? ('dash' as const) : ('line' as const), color: s.color, label: s.label })) : undefined}
      stale={stale}
    >
      {hasData ? (
        <LineChart
          points={points}
          series={series}
          label={`${metricLong(metric)} po dnech, ${formatDateShort(from)}–${formatDateShort(to)}${focus ? `, ${focus} a průměr přístrojů` : ', součet LU1–LU5'}`}
          yUnit={metric.unit}
          valueUnit={unit}
          scale={niceScale(max)}
          highlight={sel >= 0 ? sel : undefined}
          format={num}
          extraRows={
            focus
              ? (i) =>
                  own[i] != null && avgs[i] != null
                    ? [{ kind: 'none', label: 'Rozdíl', value: signed(Math.round((own[i]! - avgs[i]!) * 10) / 10), unit, strong: false }]
                    : []
              : undefined
          }
          tooltipFooter={(i) => (days[i].empty ? 'Žádný přístroj neozařoval' : `${activeCount(days[i])} z ${range.machines.length} přístrojů v provozu`)}
        />
      ) : (
        <EmptyState icon={Activity} title="Za tyto čtyři týdny nejsou data" hint="Vyberte pozdější den; data z ARIA začínají později." />
      )}
    </ChartCard>
  )
}

/** The assignment's „Provoz ozařovacích přístrojů“: machines × Datum −2 … Datum +2 (working days) around the selected day. */
function WindowHeatmap({
  range,
  metric,
  selected,
  focus,
  stale,
  onPick,
}: {
  range: Range
  metric: Metric
  selected: string
  focus: string | null
  stale: boolean
  onPick: (day: string, machine: string) => void
}) {
  const days = workdayWindow(range, selected)
  const values = days.flatMap((d) => range.machines.map((m) => d.cells.get(m)).filter(isActive).map((c) => valueOf(c, metric.code)))
  const empty = days.every((d) => d.empty)
  const under = metric.code === 'operatingHours' ? 'počet ozařovaných pacientů' : 'provozní doba přístroje (od první do poslední ozařovací aktivity)'

  return (
    <ChartCard
      title="Provoz ozařovacích přístrojů"
      subtitle={`${metricLong(metric)} · ${dayShort(days[0].day)} – ${dayShort(days[4].day)} · klik na buňku vybere den a přístroj`}
      hintLabel="Provoz ozařovacích přístrojů"
      hint={`Řádek = přístroj, sloupce = vybraný den uprostřed a dva pracovní dny před ním a po něm (víkendy se přeskakují). Velké číslo je zvolený ukazatel, pod ním ${under}. Čím tmavší modrá, tím vyšší hodnota; škála má až 4 stupně podle čtvrtin hodnot v těchto pěti dnech. „–“ = přístroj ten den neozařoval.`}
      aside={!empty ? <HeatLegend values={values} /> : undefined}
      stale={stale}
    >
      {empty ? (
        <EmptyState icon={Activity} title="Bez dat" hint="Žádný přístroj v těchto pěti pracovních dnech neměl ozařovací aktivitu." />
      ) : (
        <MachineHeatmap machines={range.machines} days={days} metric={metric} focus={focus} onPick={onPick} />
      )}
    </ChartCard>
  )
}

function DashboardSkeleton() {
  return (
    <>
      <BlockSkeleton className="h-12 w-[36rem] max-w-full" />
      <BlockSkeleton className="h-8 w-full" />
      <BlockSkeleton className="h-96" />
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
        <BlockSkeleton className="h-80" />
        <BlockSkeleton className="h-80" />
      </div>
    </>
  )
}
