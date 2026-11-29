import { useNavigate, useSearch } from '@tanstack/react-router'
import { Tabs, TabsIndicator, TabsList, TabsPanel, TabsTab } from '@ui-sdk/react/tabs'
import { Activity, Info } from 'lucide-react'
import { useEffect, useRef, type RefObject } from 'react'
import { ChartCard } from '../../components/charts/ChartCard'
import { ChartLegend } from '../../components/charts/ChartTooltip'
import { PageHeader } from '../../components/shell/PageHeader'
import { Button } from '../../components/ui/Button'
import { InfoHint } from '../../components/ui/InfoHint'
import { RollingNumber } from '../../components/ui/RollingNumber'
import { appToday } from '../../lib/appToday'
import { cn } from '../../lib/cn'
import { useLookups } from '../series/queries'
import { BlockSkeleton, EmptyState, ErrorNotice } from '../admin/pageKit'
import {
  METRIC_HINTS,
  PROGRESS_LEGEND,
  dayFull,
  dayLong,
  dayShort,
  completedOf,
  defaultDay,
  dayTotal,
  indicatorsOf,
  metricLong,
  metricTab,
  signed,
  stepWorkday,
  useMachineRange,
  workdayWindow,
  type Metric,
  type Range,
  weekdayOf,
  WEEKDAY_DATIVE,
  type WindowDay,
} from './data'
import { DayControl, type DaySource } from './DayControl'
import { ForecastCard } from './ForecastCard'
import { MachineBars } from './MachineBars'
import { MachineTable, TableKey } from './MachineTable'

/** Old data stays on screen, dimmed, while the next day's windows load. */
const dim = (stale: boolean) => cn('transition-opacity duration-150 ease-out motion-reduce:transition-none', stale && 'opacity-60')

/** Arrow keys inside these keep their own meaning (tabs, the calendar, fields, menus). */
const OWN_ARROWS =
  'input, textarea, select, [contenteditable], [role=tablist], [role=grid], [role=listbox], [role=menu], [role=radiogroup], [role=slider], [role=tree], [role=dialog]'

/**
 * Provoz LU1–LU5, laid out like the assignment's Dashboard.docx: the day control in the header, then one card whose
 * five indicator tabs switch the table „Provoz ozařovacích přístrojů“ under them, then „Průběh ozařování“ for the
 * day. The page opens on the browser's calendar date. ← and → step one working day anywhere on the
 * page outside a field or a tab list. Day and tab live in the URL (`?den=`, `?ukazatel=`).
 */
export function DashboardPage() {
  const search = useSearch({ from: '/_app/dashboard' })
  const navigate = useNavigate({ from: '/dashboard' })
  const source = useRef<DaySource>('pointer')
  const setSearch = (patch: { den?: string; ukazatel?: string }) => void navigate({ search: (prev) => ({ ...prev, ...patch }), replace: true })
  const today = appToday()
  const { range, shownDay, anchor, error, loading, stale } = useMachineRange(search.den, today)
  const indicators = range ? indicatorsOf(range.metrics) : []
  const metric = indicators.find((m) => m.code === search.ukazatel) ?? indicators[0]
  const latest = range?.latest
  const lastSelectable = latest && latest > today ? latest : today
  const dataDay = latest ? defaultDay(latest) : undefined
  const { data: lookups } = useLookups()
  // the model from Správa → Číselníky („TrueBeam“); a retired machine with the same name never wins over the active one
  const models = new Map(
    (lookups?.machines ?? [])
      .filter((m) => m.isActive && m.note)
      .map((m) => [m.name, m.note!] as const),
  )

  const setDay = (day: string, from: DaySource) => {
    source.current = from
    // The day the data is from is the page's default, so going back to it leaves the URL clean.
    setSearch({ den: day === dataDay ? undefined : day })
  }

  const keys = useRef({ anchor, lastSelectable, setDay })
  useEffect(() => {
    keys.current = { anchor, lastSelectable, setDay }
  })
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return
      if (e.target instanceof Element && e.target.closest(OWN_ARROWS)) return
      const { anchor: at, lastSelectable: last, setDay: go } = keys.current
      if (!at) return
      const next = stepWorkday(at, e.key === 'ArrowRight' ? 1 : -1)
      if (next > last) return
      e.preventDefault()
      go(next, 'key')
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  return (
    <>
      <PageHeader
        title="Provoz LU1–LU5"
        subtitle={latest ? `Data k ${dayFull(latest)} · z ARIA, bez zrušených termínů` : 'Data z ARIA · bez zrušených termínů'}
        actions={latest && anchor ? <DayControl value={anchor} today={today} latest={latest} lastSelectable={lastSelectable} onChange={setDay} /> : undefined}
      />
      <p className="sr-only" aria-live="polite">
        {shownDay ? `Vybraný den ${dayFull(shownDay)}` : ''}
      </p>
      {/* Stacked up to 1535 px (the whole page fits 1440 × 820); from 2xl the chart stands beside the table. */}
      <div className="grid grid-cols-1 gap-5 2xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        {range && dataDay && dataDay !== today && (anchor === dataDay || anchor === today) && (
          <DataDayNotice dataDay={dataDay} today={today} atToday={anchor === today} onToday={() => setDay(today, 'pointer')} onData={() => setDay(dataDay, 'pointer')} />
        )}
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
              models={models}
              stale={stale}
              source={source}
              onMetric={(ukazatel) => setSearch({ ukazatel })}
              onDay={(den) => setDay(den, 'pointer')}
            />
            <ProgressCard range={range} day={shownDay} stale={stale} />
          </>
        )}
        {!loading && <ForecastCard />}
      </div>
    </>
  )
}

/** A quiet info line (not a warning): the shown day is the last one with ARIA data, not the app's today. */
function DataDayNotice({ dataDay, today, atToday, onToday, onData }: { dataDay: string; today: string; atToday: boolean; onToday: () => void; onData: () => void }) {
  return (
    <div role="status" className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-md bg-info-bg px-3 py-2 text-small text-ink">
      <Info aria-hidden size={16} className="shrink-0 text-info" />
      <span className="min-w-0 flex-1">
        {atToday
          ? `Pro ${dayShort(today)} nejsou data z ARIA. Poslední den s daty: ${dayShort(dataDay)}`
          : `Pro dnešek (${dayShort(today)}) nejsou data z ARIA. Ukazuji poslední den s daty: ${dayShort(dataDay)}`}
      </span>
      {atToday ? (
        <Button size="sm" variant="secondary" onClick={onData}>
          Zpět na poslední den s daty
        </Button>
      ) : (
        <Button size="sm" variant="secondary" onClick={onToday}>
          Zkusit dnešek
        </Button>
      )}
    </div>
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
  models,
  stale,
  source,
  onMetric,
  onDay,
}: {
  range: Range
  days: WindowDay[]
  indicators: Metric[]
  metric: Metric
  models: Map<string, string>
  stale: boolean
  source: RefObject<DaySource>
  onMetric: (code: string) => void
  onDay: (day: string) => void
}) {
  const today = days[2]
  const prev = days[1]
  const noData = today.day > range.latest
  return (
    <section aria-label="Provoz ozařovacích přístrojů" className="@container min-w-0 overflow-hidden rounded-lg border border-line bg-surface shadow-card">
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
                  'group @container relative flex min-w-0 cursor-pointer flex-col items-start border-0 border-l border-line bg-surface px-5 py-2 text-left first:border-l-0',
                  'transition-colors duration-150 ease-out hover:bg-ink/[0.025] data-selected:hover:bg-surface motion-reduce:transition-none',
                  'outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:-outline-offset-2 focus-visible:outline-ink',
                )}
              >
                <span className="w-full text-caption font-medium text-balance text-muted group-hover:text-ink-2 group-data-selected:text-ink">
                  {metricTab(m)}
                </span>
                <span className={cn('mt-auto flex w-full min-w-0 items-baseline gap-x-2 @max-[8.5rem]:flex-col @max-[8.5rem]:items-start', dim(stale))}>
                  <span className={cn('text-h2 leading-6 font-semibold tabular-nums', today.empty ? 'text-muted' : 'text-ink-2 group-data-selected:text-ink')}>
                    {/* rolls only when the shown day's real totals change; the held day is never a placeholder */}
                    {today.empty ? '–' : <RollingNumber value={total} />}
                  </span>
                  <span className="text-caption whitespace-nowrap text-muted tabular-nums">
                  {today.empty ? (
                    noData ? 'Bez dat' : 'Bez provozu'
                  ) : delta == null ? (
                    ' '
                  ) : (
                    // a narrow tab (1024 px) puts the change under the number, in every tab alike, instead of clipping it
                    `${signed(delta)} proti ${WEEKDAY_DATIVE[weekdayOf(prev.day)]}`
                  )}
                  </span>
                </span>
              </TabsTab>
            )
          })}
          <TabsIndicator
            className={cn(
              'absolute -bottom-px left-0 h-0.5 w-(--active-tab-width) translate-x-(--active-tab-left) bg-ink',
              // Slides on `translate` only (equal tabs, so the width changes only on resize): 200 ms ease-in-out, as it
              // moves while on screen; no first placement, and a jump under reduced motion.
              'transition-[translate] duration-200 ease-[cubic-bezier(0.645,0.045,0.355,1)] data-[activation-direction=none]:transition-none motion-reduce:transition-none',
            )}
          />
        </TabsList>
        {indicators.map((m) => (
          <TabsPanel key={m.code} value={m.code} className="outline-none">
            {m.code === metric.code && (
              <>
                {/* the key goes beside the title only when the card is wide enough for the longest indicator name, so a tab
                    switch never re-wraps it */}
                <div className="flex flex-col items-start gap-2 px-5 pt-4 @4xl:min-h-6 @4xl:flex-row @4xl:items-center @4xl:justify-between">
                  <h2 className="m-0 flex items-center gap-1.5 text-h3 font-semibold text-ink">
                    {metricTab(m)} podle přístroje
                    <InfoHint label={`${metricTab(m)} podle přístroje`} wide>
                      {metricLong(m)}: {METRIC_HINTS[m.code] ?? `jednotka ${m.unit}.`} Provozní doba je čas od začátku prvního do konce
                      posledního ozařování na přístroji ten den. Sloupce jsou vybraný den a dva pracovní dny před ním a po něm. Klik na
                      datum v záhlaví vybere ten den, šipky ← → posouvají o pracovní den, víkendy se přeskakují. Data z ARIA jsou do{' '}
                      {dayFull(range.latest)}.
                    </InfoHint>
                  </h2>
                  <TableKey />
                </div>
                <div className={cn('px-5 pt-1 pb-3', dim(stale))}>
                  <MachineTable machines={range.machines} models={models} days={days} metric={m} latest={range.latest} onDay={onDay} source={source} />
                </div>
              </>
            )}
          </TabsPanel>
        ))}
      </Tabs>
    </section>
  )
}

/** „Průběh ozařování“: odzářeno and zbývá per machine for the selected day, whatever tab is chosen. */
function ProgressCard({ range, day, stale }: { range: Range; day: string; stale: boolean }) {
  const d = range.days.get(day) ?? { day, cells: new Map(), empty: true }
  // The export holds the schedule too: a day with treatments and none completed is a plan, not „nobody was treated“.
  const planned = !d.empty && [...d.cells.values()].every((c) => completedOf(c) === 0)
  return (
    <ChartCard
      className="px-5 py-4"
      title={
        <>
          Průběh ozařování <span className="font-normal text-muted">· {dayLong(day)}</span>
        </>
      }
      hintLabel="Průběh ozařování"
      hint="Ozařovaní pacienti podle přístroje za vybraný den: celý pruh je denní plán. Modrá část jsou už odzáření pacienti (dokončené termíny), oranžová pacienti, kteří ten den ještě čekají (otevřené a probíhající termíny). Číslo za pruhem je celkem, osa je počet pacientů."
      aside={<ChartLegend items={PROGRESS_LEGEND} className="min-h-[22px]" />}
      stale={stale}
    >
      <div className="flex h-full flex-col">
        <div className="min-h-0 flex-1">
          <MachineBars machines={range.machines} day={d} latest={range.latest} />
        </div>
        {planned && (
          <p className="m-0 mt-3 border-t border-line pt-3 text-caption text-muted">
            Plán dne: ARIA vede všechny termíny {dayShort(day)} jako otevřené, zatím k nim nemá žádné odzáření. Modrá část pruhů se objeví, až
            ARIA termíny dokončí.
          </p>
        )}
      </div>
    </ChartCard>
  )
}

function DashboardSkeleton() {
  return (
    <>
      <BlockSkeleton className="h-[26.5rem]" />
      <BlockSkeleton className="h-48" />
    </>
  )
}
