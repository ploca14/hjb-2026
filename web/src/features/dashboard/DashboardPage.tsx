import { useNavigate, useSearch } from '@tanstack/react-router'
import { Tabs, TabsIndicator, TabsList, TabsPanel, TabsTab } from '@ui-sdk/react/tabs'
import { Activity } from 'lucide-react'
import { useEffect, useRef, type RefObject } from 'react'
import { ChartCard } from '../../components/charts/ChartCard'
import { PageHeader } from '../../components/shell/PageHeader'
import { InfoHint } from '../../components/ui/InfoHint'
import { RollingNumber } from '../../components/ui/RollingNumber'
import { cn } from '../../lib/cn'
import { formatDateShort } from '../../ui/format'
import { BlockSkeleton, EmptyState, ErrorNotice } from '../admin/pageKit'
import {
  METRIC_HINTS,
  PROGRESS_LEGEND,
  dayFull,
  dayLong,
  dayTotal,
  defaultDay,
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
  WEEKDAY_SHORT,
  type WindowDay,
} from './data'
import { DayControl, type DaySource } from './DayControl'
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
 * day. The page opens on today (a weekend shows the Friday before); ← and → step one working day anywhere on the
 * page outside a field or a tab list. Day and tab live in the URL (`?den=`, `?ukazatel=`).
 */
export function DashboardPage() {
  const search = useSearch({ from: '/_app/dashboard' })
  const navigate = useNavigate({ from: '/dashboard' })
  const source = useRef<DaySource>('pointer')
  const setSearch = (patch: { den?: string; ukazatel?: string }) => void navigate({ search: (prev) => ({ ...prev, ...patch }), replace: true })
  const { range, shownDay, anchor, error, loading, stale } = useMachineRange(search.den)
  const indicators = range ? indicatorsOf(range.metrics) : []
  const metric = indicators.find((m) => m.code === search.ukazatel) ?? indicators[0]
  const latest = range?.latest
  const today = latest ? defaultDay(latest) : undefined

  const setDay = (day: string, from: DaySource) => {
    source.current = from
    // Today is the page's default, so going back to it leaves the URL clean.
    setSearch({ den: day === today ? undefined : day })
  }

  const keys = useRef({ anchor, latest, setDay })
  useEffect(() => {
    keys.current = { anchor, latest, setDay }
  })
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return
      if (e.target instanceof Element && e.target.closest(OWN_ARROWS)) return
      const { anchor: at, latest: last, setDay: go } = keys.current
      if (!at || !last) return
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
        subtitle={`ARIA PatientActivity, bez zrušených termínů${latest ? ` · data do ${dayFull(latest)}` : ''}`}
        actions={anchor && latest && today ? <DayControl value={anchor} today={today} latest={latest} onChange={setDay} /> : undefined}
      />
      <p className="sr-only" aria-live="polite">
        {shownDay ? `Vybraný den ${dayFull(shownDay)}` : ''}
      </p>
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
              source={source}
              onMetric={(ukazatel) => setSearch({ ukazatel })}
              onDay={(den) => setDay(den, 'pointer')}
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
  source,
  onMetric,
  onDay,
}: {
  range: Range
  days: WindowDay[]
  indicators: Metric[]
  metric: Metric
  stale: boolean
  source: RefObject<DaySource>
  onMetric: (code: string) => void
  onDay: (day: string) => void
}) {
  const today = days[2]
  const prev = days[1]
  const noData = today.day > range.latest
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
                  {/* rolls only when the shown day's real totals change; the held day is never a placeholder */}
                  {today.empty ? '–' : <RollingNumber value={total} />}
                </span>
                <span className={cn('w-full truncate text-caption text-muted tabular-nums', dim(stale))}>
                  {today.empty ? (
                    noData ? 'Bez dat' : 'Bez provozu'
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
                {/* the key always sits on its own line, so a longer indicator name never re-wraps the header on a tab switch */}
                <div className="flex flex-col items-start gap-2.5 px-5 pt-5">
                  <h2 className="m-0 flex items-center gap-1.5 text-h3 font-semibold text-ink">
                    Provoz ozařovacích přístrojů
                    <InfoHint label="Provoz ozařovacích přístrojů" wide>
                      {metricLong(m)}: {METRIC_HINTS[m.code] ?? `jednotka ${m.unit}.`} Provozní doba je čas od začátku prvního do konce
                      posledního ozařování na přístroji ten den. Sloupce jsou vybraný den a dva pracovní dny před ním a po něm. Klik na
                      datum v záhlaví vybere ten den.
                    </InfoHint>
                  </h2>
                  <TableKey metric={m} />
                </div>
                <div className={cn('px-5 pt-4 pb-4', dim(stale))}>
                  <MachineTable machines={range.machines} days={days} metric={m} latest={range.latest} onDay={onDay} source={source} />
                </div>
                <p className="m-0 border-t border-line px-5 py-3 text-caption text-muted">
                  „–“ znamená, že přístroj ten den neozařoval. Víkendy se přeskakují, šipky ← → posouvají o pracovní den. Data z ARIA
                  jsou do {dayFull(range.latest)}.
                </p>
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
  return (
    <ChartCard
      title="Průběh ozařování"
      subtitle={`${dayLong(day)} · ozařovaní pacienti podle přístroje`}
      hintLabel="Průběh ozařování"
      hint="Jeden pruh je jeden přístroj za vybraný den, celý pruh je denní plán. Modrá část jsou už odzáření pacienti (dokončené termíny), oranžová pacienti, kteří ten den ještě čekají (otevřené a probíhající termíny). Číslo za pruhem je celkem."
      legend={PROGRESS_LEGEND}
      stale={stale}
    >
      <MachineBars machines={range.machines} day={d} latest={range.latest} />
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
