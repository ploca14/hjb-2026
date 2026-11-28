import { Activity } from 'lucide-react'
import { useState } from 'react'
import { ChartCard } from '../../components/charts/ChartCard'
import { LineChart, type LinePoint, type LineSeries } from '../../components/charts/LineChart'
import { PageHeader } from '../../components/shell/PageHeader'
import { SegmentedControl } from '../../components/ui/SegmentedControl'
import { Select } from '../../components/ui/Select'
import { cn } from '../../lib/cn'
import { formatDateShort } from '../../ui/format'
import { BlockSkeleton, EmptyState, ErrorNotice } from '../admin/pageKit'
import {
  METRIC_HINTS,
  METRIC_SHORT,
  activeCount,
  dayLong,
  dayShort,
  dayTotal,
  isActive,
  isWeekend,
  metricCount,
  metricLong,
  niceScale,
  num,
  progressTotals,
  showsProgress,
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
import { MachineBars } from './MachineBars'
import { MachineTable } from './MachineTable'

const ALL = 'all'

/** „51“ for a count, „12,8 h“ for the operating time. */
const amount = (m: Metric, v: number) => (m.code === 'operatingHours' ? `${num(v)} h` : num(v))

/**
 * Provoz LU1–LU5: one toolbar (day · indicator · machine) above three views of the same ARIA PatientActivity
 * numbers: the assignment's table „Provoz ozařovacích přístrojů“ (machines × Datum −2 … Datum +2 around the selected
 * day), the selected day per machine („Průběh ozařování“ when the API splits odzářeno / zbývá), and the trend over
 * four weeks.
 */
export function DashboardPage() {
  const [date, setDate] = useState<string | undefined>()
  const [metricCode, setMetricCode] = useState<string | null>(null)
  const [focus, setFocus] = useState<string | null>(null)
  const { range, anchor, error, loading, fetching } = useMachineRange(date)
  const metrics = range ? sortMetrics(range.metrics) : []
  const metric = metrics.find((x) => x.code === metricCode) ?? metrics[0]
  const found = anchor && range ? range.days.find((d) => d.day === anchor) : undefined
  // A day outside the range still on screen (a calendar jump) keeps the last shown day, dimmed, until its data arrive.
  const [held, setHeld] = useState<DayData | undefined>(undefined)
  if (found && held?.day !== found.day) setHeld(found)
  const selected = found ?? (fetching ? held : undefined)

  return (
    <>
      <PageHeader
        title="Provoz LU1–LU5"
        subtitle={`Aktivity pacientů z ARIA bez zrušených termínů${range ? ` · data do ${dayShort(range.latest)} ${range.latest.slice(0, 4)}` : ''}`}
      />
      <div className="flex flex-col gap-5">
        {error && <ErrorNotice error={error} />}
        {loading && <DashboardSkeleton />}
        {range && !metric && <EmptyState icon={Activity} title="Žádné ukazatele" hint="Server nevrátil žádné ukazatele provozu." />}
        {range && metric && selected && (
          <>
            {/*
              One toolbar, one face: every control is 40 px tall, white, with the same 1 px border and 10 px corners,
              and its inner targets are 32 px with 6 px corners. The day steps (used most), the indicator is a select
              (six long names would not fit one row), the machine a segmented control (six short names, all in sight).
            */}
            <div role="toolbar" aria-label="Filtry provozu" className="flex flex-wrap items-center gap-3">
              <DateStepper value={anchor ?? selected.day} onChange={setDate} max={range.latest} />
              <Select
                label="Ukazatel"
                prefix="Ukazatel"
                size="md"
                options={metrics.map((x) => ({
                  value: x.code,
                  label: METRIC_SHORT[x.code] ?? x.displayName,
                  detail: amount(x, dayTotal(selected, x.code)),
                }))}
                value={metric.code}
                onValueChange={(v) => v && setMetricCode(v)}
              />
              <SegmentedControl
                label="Přístroj"
                size="md"
                track="surface"
                tone="strong"
                options={[{ value: ALL, label: 'Všechny' }, ...range.machines.map((m) => ({ value: m, label: m }))]}
                value={focus ?? ALL}
                onValueChange={(v) => setFocus(v === ALL ? null : v)}
              />
            </div>
            <div className={cn('transition-opacity duration-150 ease-out motion-reduce:transition-none', fetching && 'opacity-60')}>
              <Headline range={range} day={selected} metric={metric} focus={focus} />
            </div>
            <WindowTable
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
            <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
              <DayBars range={range} day={selected} metric={metric} focus={focus} stale={fetching} />
              <Trend range={range} metric={metric} selected={selected.day} focus={focus} stale={fetching} />
            </div>
          </>
        )}
      </div>
    </>
  )
}

/** One sentence with the selected day's numbers, then how it compares. The day itself is in the toolbar above. */
function Headline({ range, day, metric, focus }: { range: Range; day: DayData; metric: Metric; focus: string | null }) {
  const unit = unitShort(metric)
  if (day.empty)
    return (
      <div>
        <p className="m-0 text-h2 font-semibold text-ink">Žádná ozařovací aktivita.</p>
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
  const delta = prev ? Math.round((total - dayTotal(prev, metric.code)) * 10) / 10 : null
  const focusCell = focus ? day.cells.get(focus) : undefined

  return (
    <div>
      <p className="m-0 text-h2 font-semibold text-ink tabular-nums">
        {metricCount(metric, total)}
        {/* „na 5 přístrojích“ only where every running machine contributes; „6 dětských pacientů na 5 přístrojích“ misleads. */}
        {(metric.code === 'treatedPatients' || metric.code === 'operatingHours') && ` na ${n} ${n === 1 ? 'přístroji' : 'přístrojích'}`}
        {topValue > 0 && leaders.length < n && (
          <>
            , nejvíc {leaders.length > 1 ? `${leaders.slice(0, -1).join(', ')} a ${leaders[leaders.length - 1]}` : leaders[0]} ({amount(metric, topValue)})
          </>
        )}
        .
      </p>
      <p className="m-0 mt-0.5 text-small text-muted">
        {delta != null && prev && (
          <>
            {delta === 0 ? 'Stejně jako' : `O ${amount(metric, Math.abs(delta))} ${delta > 0 ? 'víc' : 'méně'} než`} {dayShort(prev.day)}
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

/**
 * The selected day per machine. For the patient count with the API's odzářeno / zbývá split it is the assignment's
 * „Průběh ozařování“; otherwise (another indicator, or an older backend without the split) plain bars of the indicator.
 */
function DayBars({ range, day, metric, focus, stale }: { range: Range; day: DayData; metric: Metric; focus: string | null; stale: boolean }) {
  const progress = showsProgress(range.machines, day, metric)
  const t = progress ? progressTotals(range.machines, day) : null
  const name = METRIC_SHORT[metric.code] ?? metric.displayName
  return (
    <ChartCard
      title={`${progress ? 'Průběh ozařování' : `${name} podle přístroje`} · ${dayShort(day.day)}`}
      subtitle={
        t
          ? t.rest === 0
            ? `Odzářeno všech ${num(t.total)} pacientů`
            : t.done === 0
              ? `Naplánováno ${num(t.total)} pacientů`
              : `Odzářeno ${num(t.done)} z ${num(t.total)} pacientů, zbývá ${num(t.rest)}`
          : metric.code === 'operatingHours'
            ? 'Od první do poslední ozařovací aktivity dne'
            : `${metricLong(metric)} na přístroj`
      }
      hintLabel="Přístroje za vybraný den"
      hint={
        progress
          ? 'Jeden pruh = jeden přístroj za vybraný den, celý pruh je denní plán. Černá část jsou už odzáření pacienti (dokončené termíny), světlá část pacienti, kteří ten den ještě čekají (otevřené a probíhající termíny).'
          : 'Jeden pruh = jeden přístroj za vybraný den. Čárkovaná čára je průměr přístrojů, které ten den ozařovaly; „bez provozu“ znamená, že přístroj neměl žádnou ozařovací aktivitu.'
      }
      stale={stale}
    >
      {day.empty ? (
        // As tall as the chart, so stepping onto an empty day moves nothing below it.
        <div className="grid min-h-[15.5rem] place-items-center">
          <EmptyState
            icon={Activity}
            title="Bez dat"
            hint={isWeekend(day.day) ? 'O víkendu se neozařovalo.' : 'Žádný přístroj ten den neměl ozařovací aktivitu, nebo data z ARIA ještě nedorazila.'}
          />
        </div>
      ) : (
        <MachineBars machines={range.machines} day={day} metric={metric} focus={focus} />
      )}
    </ChartCard>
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
      // Always a legend, also for the single total line, so choosing a machine (two lines) doesn't make the card taller.
      legend={series.map((s) => ({ kind: s.dashed ? ('dash' as const) : ('line' as const), color: s.color, label: s.label }))}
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
function WindowTable({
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
  const empty = days.every((d) => d.empty)
  const hours = metric.code === 'operatingHours'

  return (
    <ChartCard
      title="Provoz ozařovacích přístrojů"
      subtitle={`${metricLong(metric)} a ${hours ? 'počet pacientů' : 'provoz přístroje'} · ${dayShort(days[0].day)} – ${dayShort(days[4].day)}`}
      hintLabel="Provoz ozařovacích přístrojů"
      hint={`${metricLong(metric)}: ${METRIC_HINTS[metric.code] ?? `jednotka ${metric.unit}.`} Řádek = přístroj, sloupce = vybraný den (zvýrazněný) a dva pracovní dny před ním a po něm; víkendy se přeskakují. Číslo je zvolený ukazatel, pod ním ${hours ? 'počet ozařovaných pacientů' : 'provoz přístroje od první do poslední ozařovací aktivity'}. „–“ = přístroj ten den neozařoval. Klik na buňku vybere den a přístroj.`}
      stale={stale}
    >
      {empty ? (
        <EmptyState icon={Activity} title="Bez dat" hint="Žádný přístroj v těchto pěti pracovních dnech neměl ozařovací aktivitu." />
      ) : (
        <MachineTable machines={range.machines} days={days} metric={metric} focus={focus} onPick={onPick} />
      )}
    </ChartCard>
  )
}

function DashboardSkeleton() {
  return (
    <>
      <BlockSkeleton className="h-10 w-[58rem] max-w-full rounded-md" />
      <BlockSkeleton className="h-12 w-[36rem] max-w-full" />
      <BlockSkeleton className="h-[26rem]" />
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
        <BlockSkeleton className="h-80" />
        <BlockSkeleton className="h-80" />
      </div>
    </>
  )
}
