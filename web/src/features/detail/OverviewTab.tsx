import { Toggle, ToggleGroup } from '@ui-sdk/react/toggle'
import { Check, CircleAlert, Minus, TriangleAlert } from 'lucide-react'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { Fragment, useState, type ReactNode } from 'react'
import type { Schemas } from '../../app/api'
import { useHasPermission } from '../../app/auth'
import { P } from '../../app/permissions'
import { stepState, stepStateLabel, type StepState } from '../../components/detail/stepState'
import { ButtonLink } from '../../components/ui/ButtonLink'
import { InfoHint } from '../../components/ui/InfoHint'
import { cn } from '../../lib/cn'
import { formatDate, formatDateShort, relativeDays } from '../../ui/format'
import type { SeriesDetail } from '../series/queries'
import { DatesDialog } from './DatesDialog'
import { seriesToday } from './shared'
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

type Stage = { step: WorkflowStep; steps: Step[]; state: StepState }

const urgency: Record<StepState, number> = { late: 0, current: 1, pending: 2, done: 3, na: 4 }

/** One stage per workflow step; Ověření (QA) has a step per course and shows the most urgent of them. */
function stages(steps: Step[]): Stage[] {
  const groups = new Map<WorkflowStep, Step[]>()
  for (const st of [...steps].sort((a, b) => a.order - b.order)) groups.set(st.step, [...(groups.get(st.step) ?? []), st])
  return [...groups.entries()].map(([step, group]) => {
    const lead = [...group].sort((a, b) => urgency[stepState(a)] - urgency[stepState(b)])[0]!
    return { step, steps: group, state: stepState(lead) }
  })
}

const issuesLabel = (n: number) => `${n} ${n === 1 ? 'datová chyba' : n < 5 ? 'datové chyby' : 'datových chyb'}`

/**
 * Přehled: the steps as a strip (pick one to see who did it, assign it ahead or return it), then the series dates,
 * the note and open data issues. Completing the open step happens in „Teď na řadě“ above, not here.
 */
export function OverviewTab({ s, contoursCourse }: { s: SeriesDetail; contoursCourse: Schemas['CourseDto'] | null }) {
  const has = useHasPermission()
  const reduce = useReducedMotion()
  const list = stages(s.steps)
  const [picked, setPicked] = useState<WorkflowStep | null>(null)
  const stage = list.find((x) => x.step === picked) ?? null
  const openIssues = s.dataIssues.filter((d) => d.status === 'Open')
  const year = seriesToday(s).slice(0, 4)

  return (
    <div className="flex flex-col gap-5 p-6">
      <ToggleGroup<string>
        aria-label="Kroky série. Vyberte krok pro podrobnosti."
        value={stage ? [stage.step] : []}
        onValueChange={(next) => setPicked((next[0] as WorkflowStep | undefined) ?? null)}
        className="-mx-1.5 flex min-w-0 items-center overflow-x-auto [scrollbar-width:thin]"
      >
        {list.map((x, i) => (
          <Fragment key={x.step}>
            <Toggle
              value={x.step}
              className={cn(
                'flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-md border-0 bg-transparent px-1.5 text-body outline-none',
                'transition-colors duration-150 ease-out hover:bg-subtle data-pressed:bg-subtle motion-reduce:transition-none',
                'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ink',
                x.state === 'current' || x.state === 'late' ? 'font-semibold text-ink' : x.state === 'done' ? 'text-ink' : 'text-muted',
              )}
            >
              <StageIcon state={x.state} />
              {short[x.step]}
              <span className="sr-only">: {stepStateLabel[x.state].toLowerCase()}</span>
            </Toggle>
            {i < list.length - 1 && <span aria-hidden className={cn('mx-0.5 h-px min-w-2 flex-1', x.state === 'done' ? 'bg-ok/50' : 'bg-line-strong')} />}
          </Fragment>
        ))}
      </ToggleGroup>

      <AnimatePresence initial={false} mode="popLayout">
        {stage && (
          <motion.div
            key={stage.step}
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={reduce ? { duration: 0 } : { duration: 0.2, ease: [0.23, 1, 0.32, 1] }}
            className="-my-1 overflow-hidden"
          >
            <div className="my-1 rounded-md border border-line">
              <StepPanel s={s} steps={stage.steps} contoursCourse={contoursCourse} onCompleted={() => setPicked(null)} withComplete={false} />
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 border-t border-line pt-5">
        <dl className="m-0 flex flex-wrap items-center gap-x-6 gap-y-2">
          <DateFact label="CT simulace" date={s.ctSimulationDate} year={year} />
          <DateFact label="Zakreslení" date={s.contouringDate} year={year} hint="Termín konturace (krok K); od něj se počítá termín plánování." />
          <DateFact
            label="Zahájení"
            date={s.startDate}
            year={year}
            extra={s.startDate && s.daysToStart !== null ? relativeDays(s.daysToStart) : undefined}
          />
          <DateFact
            label="R&V"
            date={s.recordAndVerifyDate}
            year={year}
            hint="Datum zadání do R&V (OVS): poslední pracovní den před zahájením (bez víkendů a svátků). Počítá se samo z data zahájení."
          />
        </dl>
        {has(P.seriesEdit) && (
          <div className="-mr-3 ml-auto">
            <DatesDialog s={s} />
          </div>
        )}
      </div>

      {(s.note || openIssues.length > 0) && (
        <div className="flex flex-col gap-2">
          {s.note && (
            <p className="m-0 text-body text-ink-2">
              <span className="text-muted">Poznámka </span>
              {s.note}
            </p>
          )}
          {openIssues.map((d) => (
            <p key={d.id} className="m-0 flex items-start gap-2 rounded-md bg-caution-bg px-3 py-2 text-body text-ink">
              <TriangleAlert aria-hidden size={16} className="mt-0.5 shrink-0" />
              <span className="flex-1">
                <span className="font-medium">Datová chyba: </span>
                {d.detail}
              </span>
              {has(P.dataIssuesManage) && (
                <ButtonLink variant="text" to="/admin/data-issues" className="shrink-0">
                  {openIssues.length > 1 ? issuesLabel(openIssues.length) : 'Otevřít'}
                </ButtonLink>
              )}
            </p>
          ))}
        </div>
      )}
    </div>
  )
}

/** Figma progress strip: done a green check, the open step a filled dot, waiting an empty ring. */
function StageIcon({ state }: { state: StepState }) {
  return (
    <span
      aria-hidden
      className={cn(
        'inline-flex size-5 shrink-0 items-center justify-center rounded-full',
        state === 'done' && 'ring-[1.5px] ring-ok ring-inset text-ok',
        state === 'late' && 'bg-warn text-on-strong',
        state === 'pending' && 'ring-[1.5px] ring-line-strong ring-inset',
        state === 'na' && 'text-muted ring-1 ring-line-strong ring-inset',
      )}
    >
      {state === 'done' ? (
        <Check size={12} strokeWidth={3} />
      ) : state === 'late' ? (
        <CircleAlert size={14} strokeWidth={2.5} />
      ) : state === 'current' ? (
        <span className="size-2.5 rounded-full bg-ink" />
      ) : state === 'na' ? (
        <Minus size={12} />
      ) : null}
    </span>
  )
}

/** A date of this year without the year (21. 9.), as in Figma; any other year in full. */
function DateFact({ label, date, year, hint, extra }: { label: string; date: string | null; year: string; hint?: string; extra?: ReactNode }) {
  return (
    <div className="flex min-w-0 items-center gap-1.5 text-body">
      <dt className="flex items-center gap-1 text-muted">
        {label}
        {hint && <InfoHint label={label}>{hint}</InfoHint>}
      </dt>
      <dd className="m-0 flex items-baseline gap-x-1.5 tabular-nums">
        {date ? <span className="font-medium text-ink">{date.startsWith(year) ? formatDateShort(date) : formatDate(date)}</span> : <span className="text-muted">nezadáno</span>}
        {extra && <span className="text-small text-muted">{extra}</span>}
      </dd>
    </div>
  )
}
