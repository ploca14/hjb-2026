import { useNavigate, useSearch } from '@tanstack/react-router'
import { Tabs, TabsIndicator, TabsList, TabsPanel, TabsTab } from '@ui-sdk/react/tabs'
import { Activity } from 'lucide-react'
import { ChartCard } from '../../components/charts/ChartCard'
import { PageHeader } from '../../components/shell/PageHeader'
import { InfoHint } from '../../components/ui/InfoHint'
import { cn } from '../../lib/cn'
import { formatDateShort } from '../../ui/format'
import { BlockSkeleton, EmptyState, ErrorNotice } from '../admin/pageKit'
import {
  METRIC_HINTS,
  dayLong,
  dayShort,
  dayTotal,
  hasProgress,
  hasTimeRange,
  indicatorsOf,
  isWeekend,
  metricLong,
  metricTab,
  num,
  signed,
  useMachineRange,
  workdayWindow,
  type Metric,
  type Range,
  weekdayOf,
  WEEKDAY_SHORT,
  type WindowDay,
} from './data'
import { DateStepper } from './DateStepper'
import { MachineBars } from './MachineBars'
import { MachineTable, TableLegend } from './MachineTable'

/** Old data stays on screen, dimmed, while the next day's windows load. */
const dim = (stale: boolean) => cn('transition-opacity duration-150 ease-out motion-reduce:transition-none', stale && 'opacity-60')

/**
 * Provoz LU1–LU5, laid out like the assignment's Dashboard.docx: the day in the header, then one card whose five
 * indicator tabs switch the table „Provoz ozařovacích přístrojů“ under them, then „Průběh ozařování“ for the day.
 * The header is the only thing on the canvas; everything below it is a white card. Day and tab live in the URL.
 */
export function DashboardPage() {
  const search = useSearch({ from: '/_app/dashboard' })
  const navigate = useNavigate({ from: '/dashboard' })
  const setSearch = (patch: { den?: string; ukazatel?: string }) => void navigate({ search: (prev) => ({ ...prev, ...patch }), replace: true })
  const { range, shownDay, anchor, error, loading, stale } = useMachineRange(search.den)
  const indicators = range ? indicatorsOf(range.metrics) : []
  const metric = indicators.find((m) => m.code === search.ukazatel) ?? indicators[0]

  return (
    <>
      <PageHeader
        title="Provoz LU1–LU5"
        subtitle={`ARIA PatientActivity, bez zrušených termínů${range ? ` · data do ${dayShort(range.latest)} ${range.latest.slice(0, 4)}` : ''}`}
        actions={anchor ? <DateStepper value={anchor} onChange={(den) => setSearch({ den })} max={range?.latest} /> : undefined}
      />
      <div className="flex flex-col gap-5">
        {error && <ErrorNotice error={error} />}
        {loading && <DashboardSkeleton />}
        {range && shownDay && !metric && <EmptyState icon={Activity} title="Žádné ukazatele" hint="Server nevrátil žádné ukazatele provozu." />}
        {range && shownDay && metric && (
          <>
            <OperationsCard
              range={range}
              days={workdayWindow(range, shownDay)}
              indicators={indicators}
              metric={metric}
              stale={stale}
              onMetric={(ukazatel) => setSearch({ ukazatel })}
              onDay={(den) => setSearch({ den })}
            />
            <ProgressCard range={range} day={shownDay} stale={stale} />
          </>
        )}
      </div>
    </>
  )
}

/**
 * The indicator tabs on top of the card, the table as their panel. Each tab is a KPI: the selected day's total over
 * LU1–LU5 and the change against the previous working day (the table's −1 column).
 */
function OperationsCard({
  range,
  days,
  indicators,
  metric,
  stale,
  onMetric,
  onDay,
}: {
  range: Range
  days: WindowDay[]
  indicators: Metric[]
  metric: Metric
  stale: boolean
  onMetric: (code: string) => void
  onDay: (day: string) => void
}) {
  const today = days[2]
  const prev = days[1]
  return (
    <section aria-label="Provoz ozařovacích přístrojů" className="min-w-0 overflow-hidden rounded-lg border border-line bg-surface shadow-card">
      <Tabs value={metric.code} onValueChange={(v) => v && onMetric(v)}>
        <TabsList
          aria-label="Ukazatel"
          className="relative grid border-b border-line"
          style={{ gridTemplateColumns: `repeat(${indicators.length}, minmax(0, 1fr))` }}
        >
          {indicators.map((m) => {
            const total = dayTotal(today, m.code)
            const delta = today.empty || prev.empty ? null : total - dayTotal(prev, m.code)
            return (
              <TabsTab
                key={m.code}
                value={m.code}
                data-no-press=""
                className={cn(
                  'group @container relative flex min-w-0 cursor-pointer flex-col items-start gap-1 border-0 border-l border-line bg-surface px-5 py-4 text-left first:border-l-0',
                  'transition-colors duration-150 ease-out hover:bg-ink/[0.025] data-selected:hover:bg-surface motion-reduce:transition-none',
                  'outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ink',
                )}
              >
                <span className="w-full text-small font-medium text-balance text-muted group-hover:text-ink-2 group-data-selected:text-ink">
                  {metricTab(m)}
                </span>
                <span className={cn('mt-auto text-h1 font-semibold tabular-nums', today.empty ? 'text-muted' : 'text-ink-2 group-data-selected:text-ink', dim(stale))}>
                  {today.empty ? '–' : num(total)}
                </span>
                <span className={cn('w-full truncate text-caption text-muted tabular-nums', dim(stale))}>
                  {today.empty ? (
                    isWeekend(today.day) ? 'Víkend' : 'Bez dat'
                  ) : delta == null ? (
                    ' '
                  ) : (
                    <>
                      {signed(delta)} proti {WEEKDAY_SHORT[weekdayOf(prev.day)]}
                      {/* a narrow tab (around 1024 px) keeps „−11 proti st“; the date is in the table's −1 column */}
                      <span className="@max-[8.5rem]:hidden"> {formatDateShort(prev.day)}</span>
                    </>
                  )}
                </span>
              </TabsTab>
            )
          })}
          <TabsIndicator
            className={cn(
              'absolute -bottom-px left-(--active-tab-left) h-0.5 w-(--active-tab-width) bg-ink',
              // It moves between tabs while on screen: ease-in-out, like the series detail's tabs.
              'transition-[left,width] duration-200 ease-[cubic-bezier(0.645,0.045,0.355,1)] data-[activation-direction=none]:transition-none motion-reduce:transition-none',
            )}
          />
        </TabsList>
        {indicators.map((m) => (
          <TabsPanel key={m.code} value={m.code} className="outline-none">
            {m.code === metric.code && (
              <>
                <div className="px-5 pt-5">
                  <h2 className="m-0 flex items-center gap-1.5 text-h3 font-semibold text-ink">
                    Provoz ozařovacích přístrojů
                    <InfoHint label="Provoz ozařovacích přístrojů" wide>
                      {metricLong(m)}: {METRIC_HINTS[m.code] ?? `jednotka ${m.unit}.`} Řádek je přístroj, sloupce jsou vybraný den a dva
                      pracovní dny před ním a po něm, víkendy se přeskakují. Pod číslem je provozní doba přístroje od první do poslední
                      ozařovací aktivity. Klik na datum v záhlaví vybere ten den.
                    </InfoHint>
                  </h2>
                </div>
                <div className={cn('px-5 pt-3 pb-4', dim(stale))}>
                  <MachineTable machines={range.machines} days={days} metric={m} latest={range.latest} onDay={onDay} />
                </div>
                <TableLegend metric={m} timeRange={hasTimeRange(days)} />
              </>
            )}
          </TabsPanel>
        ))}
      </Tabs>
    </section>
  )
}

/** „Průběh ozařování“: ozařovaní pacienti of the selected day per machine, whatever tab is chosen. */
function ProgressCard({ range, day, stale }: { range: Range; day: string; stale: boolean }) {
  const d = range.days.get(day) ?? { day, cells: new Map(), empty: true }
  // Whether the backend sends the odzářeno / zbývá split at all; an empty day keeps the legend of its neighbours.
  const progress = [...range.days.values()].some((x) => !x.empty && hasProgress(range.machines, x))
  return (
    <ChartCard
      title="Průběh ozařování"
      subtitle={`${dayLong(day)} · ozařovaní pacienti podle přístroje`}
      hintLabel="Průběh ozařování"
      hint={
        progress
          ? 'Jeden pruh je jeden přístroj za vybraný den, celý pruh je denní plán. Černá část jsou už odzáření pacienti (dokončené termíny), světlá část pacienti, kteří ten den ještě čekají (otevřené a probíhající termíny).'
          : 'Jeden pruh je jeden přístroj za vybraný den: počet ozařovaných pacientů. Rozdělení na odzářené a zbývající pacienty server zatím neposílá.'
      }
      stale={stale}
    >
      <MachineBars machines={range.machines} day={d} progress={progress} />
    </ChartCard>
  )
}

function DashboardSkeleton() {
  return (
    <>
      <BlockSkeleton className="h-[33rem]" />
      <BlockSkeleton className="h-80" />
    </>
  )
}
