import { Menu, MenuContent, MenuItemIndicator, MenuRadioGroup, MenuRadioItem, MenuTrigger } from '@ui-sdk/react/menu'
import { Check } from 'lucide-react'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { useState } from 'react'
import type { Schemas } from '../../app/api'
import { useHasPermission, useMe, type Me } from '../../app/auth'
import { P } from '../../app/permissions'
import { stepLabel, stepState } from '../../components/detail/stepState'
import { Button } from '../../components/ui/Button'
import { toast } from '../../components/ui/toast'
import { cn } from '../../lib/cn'
import { errorText } from '../../ui/errors'
import { formatDate, formatDateShort, formatDateTime, relativeDays, roleLabel } from '../../ui/format'
import { useAssignStep, type SeriesDetail, type WorkflowStep } from '../series/queries'
import { Card } from './Card'
import { ContoursLink } from './contours/ContoursLink'
import { DAY, menuContent, menuItem, seriesToday, toDay, useCandidates } from './shared'
import { CompleteForm } from './StepPanel'

type Step = Schemas['StepDto']

const NONE = 'none'
const days = (n: number) => `${n} ${n === 1 ? 'den' : n < 5 ? 'dny' : 'dní'}`

/** What the primary button says: the step in plain words, so it reads as a statement the user confirms. */
const doneLabel: Record<WorkflowStep, string> = {
  CtSimulation: 'CT simulace je hotová',
  DataDownload: 'Data jsou stažená',
  Contouring: 'Konturace je hotová',
  Planning: 'Plán je hotový',
  Verification: 'Ověření je hotové',
  RecordAndVerify: 'Zadáno do R&V',
  Start: 'Léčba zahájena',
}

/** Feminine steps take „ji“, the rest „ho“. */
const pronoun = (step: WorkflowStep) => (step === 'Contouring' || step === 'CtSimulation' ? 'ji' : 'ho')

/** Null when the user may complete the step; otherwise one short sentence that says who can. */
function whoCanComplete(me: Me | null | undefined, st: Step): string | null {
  if (!st.responsibleRole) return 'Tento krok dokončí systém.'
  if (!me?.permissions.includes(P.stepComplete)) return 'Nemáte oprávnění dokončovat kroky.'
  if (st.responsibleRole === me.roleName || me.permissions.includes(P.stepOverride)) return null
  return `Dokončit ${pronoun(st.step)} může ${(roleLabel[st.responsibleRole] ?? st.responsibleRole).toLocaleLowerCase('cs-CZ')}.`
}

/**
 * „Teď na řadě“: the open step of the series, what to do, who and by when, and the one action that finishes it.
 * Ověření (QA) is per course, so it can list several open steps, each with its own action.
 */
export function NowCard({ s, contoursCourse }: { s: SeriesDetail; contoursCourse: Schemas['CourseDto'] | null }) {
  const open = s.steps.filter((st) => st.status === 'Open').sort((a, b) => a.order - b.order)
  const stage = open.filter((st) => st.step === (s.currentStep ?? open[0]?.step))

  return (
    <Card aria-labelledby="now-title" className="p-6">
      <p className="m-0 text-label font-semibold text-muted uppercase">
        {stage.length > 0 ? 'Teď na řadě' : 'Stav série'}
        {s.isArchived && <span className="font-normal normal-case tracking-normal"> · série je v archivu</span>}
      </p>
      {stage.length === 0 ? (
        <AllDone s={s} />
      ) : (
        <>
          <h2 id="now-title" className="m-0 mt-2 text-display font-semibold text-ink">
            {stage[0]!.displayName}
          </h2>
          <ul className="m-0 mt-2 list-none p-0">
            {stage.map((st) => (
              <NowStep
                key={st.id}
                s={s}
                st={st}
                heading={stage.length > 1 ? `Kurz ${st.courseCode ?? ''}` : null}
                contoursCourse={st.step === 'Contouring' ? contoursCourse : null}
              />
            ))}
          </ul>
        </>
      )}
    </Card>
  )
}

function AllDone({ s }: { s: SeriesDetail }) {
  const last = [...s.steps].filter((st) => st.status === 'Done').sort((a, b) => b.order - a.order)[0]
  return (
    <>
      <h2 id="now-title" className="m-0 mt-2 text-display font-semibold text-ink">
        Vše hotovo
      </h2>
      <p className="m-0 mt-2 text-body text-ink-2">
        {last && (last.completedByName || last.completedAt) ? (
          <>
            Poslední krok {stepLabel(last)}
            {last.completedByName && ` dokončil/a ${last.completedByName}`}
            {last.completedAt && ` ${formatDateTime(last.completedAt)}`}.
          </>
        ) : (
          'Všechny kroky série jsou hotové.'
        )}
      </p>
    </>
  )
}

function NowStep({ s, st, heading, contoursCourse }: { s: SeriesDetail; st: Step; heading: string | null; contoursCourse: Schemas['CourseDto'] | null }) {
  const { data: me } = useMe()
  const [completing, setCompleting] = useState(false)
  const reduce = useReducedMotion()
  const refusal = whoCanComplete(me, st)
  const label = stepLabel(st)

  return (
    <li className={cn(heading && 'border-t border-line pt-4 first:border-t-0 first:pt-2 [&+&]:mt-4')}>
      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
        <div className="flex min-w-0 flex-col gap-2">
          {heading && <h3 className="m-0 text-h3 font-semibold text-ink">{heading}</h3>}
          <DueLine s={s} st={st} />
          <WhoLine st={st} />
        </div>
        <div className="ml-auto flex flex-wrap items-center justify-end gap-x-4 gap-y-2">
          {refusal && <p className="m-0 text-body text-muted">{refusal}</p>}
          <div className="flex items-center gap-2">
            {contoursCourse && (
              <ContoursLink
                courseId={contoursCourse.id}
                code={contoursCourse.code}
                label={s.courses.length > 1 ? `Kontury ${contoursCourse.code}` : 'Otevřít kontury'}
                size="md"
                className="ml-0"
              />
            )}
            {!refusal && (
              <Button
                key="complete"
                type="button"
                variant={completing ? 'secondary' : 'primary'}
                icon={Check}
                aria-expanded={completing}
                aria-label={heading ? `${doneLabel[st.step]}: ${label}` : undefined}
                onClick={() => setCompleting(!completing)}
              >
                {doneLabel[st.step]}
              </Button>
            )}
          </div>
        </div>
      </div>
      <AnimatePresence initial={false}>
        {completing && (
          <motion.div
            key="handover"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={reduce ? { duration: 0 } : { duration: 0.22, ease: [0.23, 1, 0.32, 1] }}
            className="overflow-hidden"
          >
            <div className="pt-4">
              <CompleteForm s={s} st={st} onCancel={() => setCompleting(false)} onDone={() => setCompleting(false)} />
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </li>
  )
}

/** „18 dní po termínu“ in the overdue colour, or the due date and how far it is. */
function DueLine({ s, st }: { s: SeriesDetail; st: Step }) {
  const late = stepState(st) === 'late'
  const dueIn = st.dueDate ? Math.round((toDay(st.dueDate) - toDay(seriesToday(s))) / DAY) : null
  const text = !st.dueDate
    ? st.step === 'Contouring' && !s.contouringDate
      ? 'Bez termínu, chybí datum zakreslení'
      : 'Bez termínu'
    : late
      ? dueIn !== null && dueIn < 0
        ? `${days(-dueIn)} po termínu`
        : 'Po termínu'
      : `Termín ${formatDate(st.dueDate)}${dueIn !== null ? `, ${relativeDays(dueIn)}` : ''}`
  return (
    <p className={cn('m-0 flex items-center gap-2 text-body tabular-nums', late ? 'text-warn' : st.dueDate ? 'text-ink-2' : 'text-muted')}>
      <span aria-hidden className={cn('size-2 shrink-0 rounded-full', late ? 'bg-warn' : st.dueDate ? 'bg-brand' : 'bg-line-strong')} />
      {text}
    </p>
  )
}

/** „Dělá: Novák (lékař) · mělo být hotovo 10. 9.  Změnit“. */
function WhoLine({ st }: { st: Step }) {
  const has = useHasPermission()
  const candidates = useCandidates()
  const assign = useAssignStep()
  const [optimistic, setOptimistic] = useState<string | null>(null)
  const role = st.responsibleRole ? (roleLabel[st.responsibleRole] ?? st.responsibleRole).toLocaleLowerCase('cs-CZ') : null
  const label = stepLabel(st)

  if (!role) return <p className="m-0 text-body text-ink-2">Dělá systém, nikdo ho nedokončuje ručně.</p>

  const people = candidates(st.responsibleRole).map((u) => ({ value: String(u.id), label: u.displayName }))
  if (st.assigneeUserId && !people.some((p) => p.value === String(st.assigneeUserId)))
    people.push({ value: String(st.assigneeUserId), label: st.assigneeName ?? `#${st.assigneeUserId}` })
  const options = [{ value: NONE, label: 'Nepřiřazeno' }, ...people]
  const value = optimistic ?? (st.assigneeUserId ? String(st.assigneeUserId) : NONE)
  const name = value === NONE ? null : (options.find((o) => o.value === value)?.label ?? st.assigneeName)

  const onAssign = (next: string) => {
    if (next === value) return
    setOptimistic(next)
    const who = options.find((o) => o.value === next)?.label
    assign.mutate(
      { stepId: st.id, assigneeUserId: next === NONE ? null : Number(next) },
      {
        onSuccess: () => toast({ title: next === NONE ? 'Řešitel odebrán' : 'Řešitel přiřazen', description: `${label}${next === NONE ? '' : ` → ${who}`}`, tone: 'ok' }),
        onError: (e) => toast({ title: 'Řešitele se nepodařilo změnit', description: errorText(e), tone: 'warn' }),
        onSettled: () => setOptimistic(null),
      },
    )
  }

  return (
    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-body text-ink-2">
      <span>
        Dělá: {name ? <span className="text-ink">{name}</span> : <span className="text-muted">zatím nikdo</span>} ({role})
        {st.isLate && st.dueDate && <span className="tabular-nums"> · mělo být hotovo {formatDateShort(st.dueDate)}</span>}
      </span>
      {has(P.seriesAssign) && (
        <Menu>
          <MenuTrigger
            aria-label={`${name ? 'Změnit' : 'Přiřadit'} řešitele kroku ${label}`}
            disabled={assign.isPending}
            className="cursor-pointer rounded-xs border-0 bg-transparent p-0 font-medium text-ink underline decoration-1 underline-offset-3 outline-none hover:decoration-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
          >
            {name ? 'Změnit' : 'Přiřadit'}
          </MenuTrigger>
          <MenuContent sideOffset={6} align="start" className={cn(menuContent, 'max-h-80 overflow-y-auto')}>
            <MenuRadioGroup value={value} onValueChange={(v) => onAssign(String(v))}>
              {options.map((o) => (
                <MenuRadioItem key={o.value} value={o.value} className={menuItem}>
                  <MenuItemIndicator keepMounted className="inline-flex size-4 shrink-0 items-center justify-center data-unchecked:invisible">
                    <Check aria-hidden size={14} />
                  </MenuItemIndicator>
                  <span className={cn(o.value === NONE && 'text-muted')}>{o.label}</span>
                </MenuRadioItem>
              ))}
            </MenuRadioGroup>
          </MenuContent>
        </Menu>
      )}
    </div>
  )
}
