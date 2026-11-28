import { Link } from '@tanstack/react-router'
import { Tabs, TabsList, TabsPanel, TabsTab } from '@ui-sdk/react/tabs'
import { Check, CircleAlert, Minus, TriangleAlert } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import type { Schemas } from '../../app/api'
import { useHasPermission } from '../../app/auth'
import { P } from '../../app/permissions'
import { stepState, stepStateLabel, type StepState } from '../../components/detail/stepState'
import { InfoHint } from '../../components/ui/InfoHint'
import { cn } from '../../lib/cn'
import { formatDate, relativeDays } from '../../ui/format'
import type { SeriesDetail } from '../series/queries'
import { Badge } from './Badge'
import { Card } from './Card'
import { StepPanel } from './StepPanel'

type Step = Schemas['StepDto']
type WorkflowStep = Schemas['WorkflowStep']

const short: Record<WorkflowStep, string> = {
  CtSimulation: 'CT',
  DataDownload: 'Stažení',
  Contouring: 'Konturace',
  Planning: 'Plánování',
  Verification: 'QA',
  RecordAndVerify: 'R&V',
  Start: 'Zahájení',
}

type Stage = { step: WorkflowStep; steps: Step[]; state: StepState; code: string }

const urgency: Record<StepState, number> = { late: 0, current: 1, pending: 2, done: 3, na: 4 }

/** One stage per workflow step; Ověření (QA) has a step per course and shows the most urgent of them. */
function stages(steps: Step[]): Stage[] {
  const groups = new Map<WorkflowStep, Step[]>()
  for (const st of [...steps].sort((a, b) => a.order - b.order)) groups.set(st.step, [...(groups.get(st.step) ?? []), st])
  return [...groups.entries()].map(([step, group]) => {
    const lead = [...group].sort((a, b) => urgency[stepState(a)] - urgency[stepState(b)])[0]!
    return { step, steps: group, state: stepState(lead), code: lead.shortCode }
  })
}

/** The stage to show first: the current one, else the first not done, else the last. */
const defaultStage = (s: SeriesDetail, list: Stage[]) =>
  (list.find((x) => x.step === s.currentStep) ?? list.find((x) => x.state !== 'done' && x.state !== 'na') ?? list.at(-1))?.step ?? null

const issuesLabel = (n: number) => `${n} ${n === 1 ? 'datová chyba' : n < 5 ? 'datové chyby' : 'datových chyb'}`

/** Dates, the few states that matter, then the stepper and the selected step. One card, one place for step actions. */
export function SummaryCard({ s, contoursCourse }: { s: SeriesDetail; contoursCourse: Schemas['CourseDto'] | null }) {
  const has = useHasPermission()
  const list = stages(s.steps)
  const [picked, setPicked] = useState<WorkflowStep | null>(null)
  const value = picked && list.some((x) => x.step === picked) ? picked : defaultStage(s, list)
  const openIssues = s.dataIssues.filter((d) => d.status === 'Open')

  return (
    <Card aria-label={`Série ${s.code}: termíny a kroky`}>
      <div className="flex flex-wrap items-start justify-between gap-x-8 gap-y-3 px-5 pt-4 pb-4">
        <dl className="m-0 flex flex-wrap gap-x-10 gap-y-3">
          <DateFact label="CT simulace" date={s.ctSimulationDate} />
          <DateFact label="Zakreslení" date={s.contouringDate} hint="Termín konturace (krok K); od něj se počítá termín plánování." />
          <DateFact label="Zahájení" date={s.startDate} extra={s.startDate && s.daysToStart !== null ? relativeDays(s.daysToStart) : undefined} />
          <DateFact
            label="R&V (OVS)"
            date={s.recordAndVerifyDate}
            hint="Datum zadání do R&V: poslední pracovní den před zahájením (bez víkendů a svátků). Počítá se samo z data zahájení."
          />
        </dl>
        {(s.highlights.hasOverdueStep || openIssues.length > 0) && (
          <div className="flex flex-wrap items-center gap-1.5">
            {s.highlights.hasOverdueStep && <Badge tone="warn">Po termínu</Badge>}
            {openIssues.length > 0 &&
              (has(P.dataIssuesManage) ? (
                <Link
                  to="/admin/data-issues"
                  className="rounded-full outline-none hover:[&>span]:border-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
                >
                  <Badge tone="caution">{issuesLabel(openIssues.length)}</Badge>
                </Link>
              ) : (
                <Badge tone="caution">{issuesLabel(openIssues.length)}</Badge>
              ))}
          </div>
        )}
      </div>

      {(s.note || openIssues.length > 0) && (
        <div className="flex flex-col gap-2 px-5 pb-4">
          {s.note && (
            <p className="m-0 line-clamp-2 text-small text-ink-2">
              <span className="text-caption text-muted">Poznámka </span>
              {s.note}
            </p>
          )}
          {openIssues.map((d) => (
            <p key={d.id} className="m-0 flex items-start gap-2 rounded-md bg-caution-bg px-3 py-2 text-small text-ink">
              <TriangleAlert aria-hidden size={14} className="mt-0.5 shrink-0" />
              <span>
                <span className="font-medium">Datová chyba: </span>
                {d.detail}
              </span>
            </p>
          ))}
        </div>
      )}

      <Tabs value={value} onValueChange={(v) => v && setPicked(v as WorkflowStep)}>
        <TabsList aria-label="Kroky série" className="flex items-center overflow-x-auto border-t border-line px-3 py-2.5">
          {list.map((x, i) => (
            <TabsTab
              key={x.step}
              value={x.step}
              className="group flex min-w-max flex-1 cursor-pointer items-center gap-1 border-0 bg-transparent p-0 text-left outline-none last:flex-none"
            >
              <span
                className={cn(
                  'flex items-center gap-2 rounded-md py-1.5 pr-2.5 pl-1.5 transition-colors duration-150 ease-out motion-reduce:transition-none',
                  'group-hover:bg-subtle group-data-selected:bg-subtle group-data-selected:ring-1 group-data-selected:ring-line-strong group-data-selected:ring-inset',
                  'group-focus-visible:outline-2 group-focus-visible:outline-offset-1 group-focus-visible:outline-ink',
                )}
              >
                <StageIcon state={x.state} code={x.code} />
                <span
                  className={cn(
                    'text-small whitespace-nowrap',
                    x.state === 'na' ? 'text-muted' : 'text-ink',
                    x.state === 'current' || x.state === 'late' ? 'font-semibold' : 'font-medium',
                  )}
                >
                  {short[x.step]}
                </span>
                <span className="sr-only">: {stepStateLabel[x.state].toLowerCase()}</span>
              </span>
              {i < list.length - 1 && (
                <span aria-hidden className={cn('mx-1 h-px min-w-4 flex-1', x.state === 'done' ? 'bg-ok/60' : 'bg-line-strong/60')} />
              )}
            </TabsTab>
          ))}
        </TabsList>
        {list.map((x) => (
          <TabsPanel
            key={x.step}
            value={x.step}
            aria-label={`Krok ${short[x.step]}`}
            className="border-t border-line outline-none transition-opacity duration-150 ease-out starting:opacity-0 motion-reduce:transition-none"
          >
            <StepPanel s={s} steps={x.steps} contoursCourse={contoursCourse} onCompleted={() => setPicked(null)} />
          </TabsPanel>
        ))}
      </Tabs>
    </Card>
  )
}

function StageIcon({ state, code }: { state: StepState; code: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        'inline-flex size-6 shrink-0 items-center justify-center rounded-full text-caption font-semibold tabular-nums',
        state === 'done' && 'bg-ok-bg text-ok',
        state === 'current' && 'bg-brand text-on-strong',
        state === 'late' && 'bg-warn text-on-strong',
        state === 'pending' && 'bg-surface text-ink-2 ring-1 ring-line-strong ring-inset',
        state === 'na' && 'border border-dashed border-line-strong text-muted',
      )}
    >
      {state === 'done' ? (
        <Check size={14} strokeWidth={2.75} />
      ) : state === 'late' ? (
        <CircleAlert size={15} strokeWidth={2.25} />
      ) : state === 'na' ? (
        <Minus size={13} />
      ) : (
        code
      )}
    </span>
  )
}

function DateFact({ label, date, hint, extra }: { label: string; date: string | null; hint?: string; extra?: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="flex items-center gap-1 text-caption text-muted">
        {label}
        {hint && <InfoHint label={label}>{hint}</InfoHint>}
      </dt>
      <dd className="m-0 mt-0.5 flex items-baseline gap-x-2 text-body tabular-nums">
        {date ? <span className="font-medium text-ink">{formatDate(date)}</span> : <span className="text-muted">Nezadáno</span>}
        {extra && <span className="text-small text-muted">{extra}</span>}
      </dd>
    </div>
  )
}
