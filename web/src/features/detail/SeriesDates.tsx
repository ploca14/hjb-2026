import type { ReactNode } from 'react'
import type { Schemas } from '../../app/api'
import { useHasPermission } from '../../app/auth'
import { P } from '../../app/permissions'
import { stepState } from '../../components/detail/stepState'
import { InfoHint } from '../../components/ui/InfoHint'
import { cn } from '../../lib/cn'
import { relativeDays } from '../../ui/format'
import { DraftChip } from '../series/DraftChip'
import type { SeriesDetail } from '../series/queries'
import { DatesDialog } from './DatesDialog'
import { DAY, formatDay, seriesToday, toDay } from './shared'

type WorkflowStep = Schemas['WorkflowStep']
type Fact = { label: string; date: string | null; step: WorkflowStep; hint?: string }

const facts = (s: SeriesDetail): Fact[] => [
  { label: 'CT simulace', date: s.ctSimulationDate, step: 'CtSimulation' },
  { label: 'Zakreslení', date: s.contouringDate, step: 'Contouring', hint: 'Termín konturace (krok K); od něj se počítá termín plánování.' },
  { label: 'Zahájení', date: s.startDate, step: 'Start' },
  {
    label: 'R&V',
    date: s.recordAndVerifyDate,
    step: 'RecordAndVerify',
    hint: 'Datum zadání do R&V (OVS): poslední pracovní den před zahájením (bez víkendů a svátků). Počítá se samo z data zahájení.',
  },
]

const LONG = 60
const days = (n: number) => `${n} ${n === 1 ? 'den' : n < 5 ? 'dny' : 'dní'}`

/**
 * How far the date is: „za 70 dní“, „před 3 dny“; overdue (past while its step is still open) in the warn colour.
 * Nothing for a date long past whose step is done: „před 3 650 dny“ says nothing.
 */
function relation(s: SeriesDetail, f: Fact): { text: string; late: boolean } | null {
  if (!f.date) return null
  const n = Math.round((toDay(f.date) - toDay(seriesToday(s))) / DAY)
  const steps = s.steps.filter((st) => st.step === f.step)
  const done = steps.length > 0 && steps.every((st) => ['done', 'na'].includes(stepState(st)))
  if (n < 0 && !done) return { text: n < -LONG ? 'po termínu' : `${days(-n)} po termínu`, late: true }
  if (n >= -LONG) return { text: relativeDays(n), late: false }
  return null
}

/**
 * The series dates. `list` is the card in the left column next to the tree (each date with how far it is), `row` the
 * line under the step strip where there is no left column.
 */
export function SeriesDates({ s, layout }: { s: SeriesDetail; layout: 'list' | 'row' }) {
  const has = useHasPermission()
  const today = seriesToday(s)
  const edit = has(P.seriesEdit) && (
    <span className="inline-flex items-center gap-1">
      <DraftChip seriesId={s.id} stepPrefix="dates" />
      <DatesDialog s={s} />
    </span>
  )

  if (layout === 'row')
    return (
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <dl className="m-0 flex flex-wrap items-center gap-x-6 gap-y-2">
          {facts(s).map((f) => (
            <div key={f.label} className="flex min-w-0 items-center gap-1.5 text-body">
              <Label f={f} />
              <dd className="m-0 flex items-baseline gap-x-1.5 tabular-nums">
                <Value date={f.date} today={today} />
                {f.step === 'Start' && f.date && s.daysToStart !== null && <span className="text-small text-muted">{relativeDays(s.daysToStart)}</span>}
              </dd>
            </div>
          ))}
        </dl>
        {edit && <div className="-mr-3 ml-auto">{edit}</div>}
      </div>
    )

  return (
    <section aria-labelledby="dates-title" className="rounded-lg border border-line bg-surface p-2 shadow-card">
      <header className="flex min-h-8 items-center justify-between gap-2 pl-2">
        <h2 id="dates-title" className="m-0 text-label font-semibold text-muted uppercase">
          Termíny
        </h2>
        {edit}
      </header>
      <dl className="m-0 flex flex-col gap-3 px-2 pt-2 pb-2">
        {facts(s).map((f) => {
          const r = relation(s, f)
          return (
            <div key={f.label} className="flex min-w-0 flex-col gap-0.5">
              <Label f={f} className="text-small" />
              {/* The date on the left, how far it is on the right edge (Milan, 28. 11.): the dates line up, so do the hints. */}
              <dd className="m-0 flex items-baseline justify-between gap-x-3 text-body tabular-nums">
                <Value date={f.date} today={today} />
                {r && <span className={cn('text-right text-small', r.late ? 'text-warn' : 'text-muted')}>{r.text}</span>}
              </dd>
            </div>
          )
        })}
      </dl>
    </section>
  )
}

function Label({ f, className }: { f: Fact; className?: string }) {
  return (
    <dt className={cn('flex items-center gap-1 text-muted', className)}>
      {f.label}
      {f.hint && <InfoHint label={f.label}>{f.hint}</InfoHint>}
    </dt>
  )
}

function Value({ date, today }: { date: string | null; today: string }): ReactNode {
  return date ? <span className="font-medium text-ink">{formatDay(date, today)}</span> : <span className="text-muted">nezadáno</span>
}
