import { Check, Undo2 } from 'lucide-react'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { useState, type ReactNode } from 'react'
import type { Schemas } from '../../app/api'
import { useHasPermission, useMe } from '../../app/auth'
import { P } from '../../app/permissions'
import { StatusPill } from '../../components/detail/StatusPill'
import { stepLabel, stepState } from '../../components/detail/stepState'
import { Avatar } from '../../components/ui/Avatar'
import { Button, buttonClass } from '../../components/ui/Button'
import { InfoHint } from '../../components/ui/InfoHint'
import { Select } from '../../components/ui/Select'
import { toast } from '../../components/ui/toast'
import { Tooltip } from '../../components/ui/Tooltip'
import { cn } from '../../lib/cn'
import { errorText } from '../../ui/errors'
import { formatDate, formatDateTime, roleLabel } from '../../ui/format'
import { useAssignStep, useCompleteStep, useReopenStep, type SeriesDetail } from '../series/queries'
import { ReopenStepDialog } from '../series/ReopenStepDialog'
import { completeRefusal, isReopenable, reopenRefusal } from '../series/steps'
import { useCandidates } from './shared'

type Step = Schemas['StepDto']

const NONE = 'none'

/** The step that opens after `st` is completed and gets a hand-over: the next pending step with a role. */
const nextStep = (s: SeriesDetail, st: Step) => s.steps.find((x) => x.order > st.order && x.status === 'Pending' && x.responsibleRole)

/**
 * The steps of one stage of the stepper, the only place with step actions. Usually one step; Ověření (QA) has one
 * per course.
 */
export function StepPanel({
  s,
  steps,
  onCompleted,
  withComplete = true,
}: {
  s: SeriesDetail
  steps: Step[]
  onCompleted: () => void
  /** False where „Teď na řadě“ already offers Hotovo for the open step, so the page has one place to complete it. */
  withComplete?: boolean
}) {
  const [completing, setCompleting] = useState<number | null>(null)
  return (
    <ul className="m-0 list-none p-0">
      {steps.map((st) => (
        <StepRow
          key={st.id}
          s={s}
          st={st}
          open={completing === st.id}
          onOpenChange={(open) => setCompleting(open ? st.id : null)}
          onCompleted={onCompleted}
          withComplete={withComplete}
        />
      ))}
    </ul>
  )
}

function Fact({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <div className={cn('flex min-w-0 flex-col gap-0.5', className)}>
      <dt className="text-caption text-muted">{label}</dt>
      <dd className="m-0 flex min-h-10 items-center text-body text-ink tabular-nums">{children}</dd>
    </div>
  )
}

function Person({ name }: { name: string | null | undefined }) {
  return name ? (
    <span className="inline-flex min-w-0 items-center gap-2">
      <Avatar name={name} />
      <span className="truncate">{name}</span>
    </span>
  ) : (
    <span className="text-muted">Nepřiřazeno</span>
  )
}

function StepRow({
  s,
  st,
  open,
  onOpenChange,
  onCompleted,
  withComplete,
}: {
  s: SeriesDetail
  st: Step
  open: boolean
  onOpenChange: (open: boolean) => void
  onCompleted: () => void
  withComplete: boolean
}) {
  const { data: me } = useMe()
  const has = useHasPermission()
  const candidates = useCandidates()
  const assign = useAssignStep()
  const reopen = useReopenStep()
  const [optimistic, setOptimistic] = useState<string | null>(null)
  const [reopening, setReopening] = useState(false)
  const reduce = useReducedMotion()

  const state = stepState(st)
  const label = stepLabel(st)
  const editable = st.status === 'Open' || st.status === 'Pending'
  const canAssign = has(P.seriesAssign) && !!st.responsibleRole && editable
  const refusal = completeRefusal(me, st.responsibleRole, st.displayName)
  const canComplete = withComplete && st.status === 'Open' && !!st.responsibleRole
  // Only the last done step goes back (a mistaken Hotovo); the API refuses any other.
  const canReopen = isReopenable(s.steps, st)
  const reopenBlock = canReopen ? reopenRefusal(me, st.responsibleRole, st.displayName) : null
  const assignee = optimistic ?? (st.assigneeUserId ? String(st.assigneeUserId) : NONE)

  const people = candidates(st.responsibleRole).map((u) => ({ value: String(u.id), label: u.displayName }))
  if (st.assigneeUserId && !people.some((p) => p.value === String(st.assigneeUserId)))
    people.push({ value: String(st.assigneeUserId), label: st.assigneeName ?? `#${st.assigneeUserId}` })
  const options = [{ value: NONE, label: 'Nepřiřazeno' }, ...people]

  const onAssign = (value: string | null) => {
    if (!value || value === assignee) return
    setOptimistic(value)
    const name = options.find((o) => o.value === value)?.label
    assign.mutate(
      { stepId: st.id, assigneeUserId: value === NONE ? null : Number(value) },
      {
        onSuccess: () => toast({ title: value === NONE ? 'Řešitel odebrán' : 'Řešitel přiřazen', description: `${label}${value === NONE ? '' : ` → ${name}`}`, tone: 'ok' }),
        onError: (e) => toast({ title: 'Řešitele se nepodařilo změnit', description: errorText(e), tone: 'warn' }),
        onSettled: () => setOptimistic(null),
      },
    )
  }

  const role = st.responsibleRole ? (roleLabel[st.responsibleRole] ?? st.responsibleRole) : 'systém'

  const confirmReopen = (reason: string) =>
    reopen.mutateAsync({ stepId: st.id, reason }).then(
      () => {
        toast({ title: 'Krok vrácen', description: `Krok ${label} je znovu otevřený.`, tone: 'ok' })
        setReopening(false)
        onCompleted()
      },
      (e) => {
        toast({ title: 'Krok se nepodařilo vrátit', description: errorText(e), tone: 'warn' })
        setReopening(false)
      },
    )

  return (
    <li id={`step-${st.id}`} data-step={st.step} data-state={state} className="border-t border-line first:border-t-0">
      <div className="flex flex-wrap items-center gap-x-10 gap-y-3 px-5 py-4">
        <div className="min-w-48 flex-1 basis-56">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <h3 className="m-0 text-h3 font-semibold text-ink">{label}</h3>
            {st.step === 'Verification' && (
              <InfoHint label={label}>Ověření plánu fyzikem, pro každý kurz zvlášť. Nevztahuje se, když technika ověření nevyžaduje.</InfoHint>
            )}
            <StatusPill state={state} />
          </div>
          <p className="m-0 mt-0.5 text-caption text-muted">
            {role}
            {st.isReportedToAria && ' · hlásí se do ARIA'}
          </p>
        </div>

        <dl className="m-0 flex flex-wrap items-start gap-x-10 gap-y-3">
          {state === 'done' ? (
            <>
              <Fact label="Dokončil/a">
                {st.completedByName ? (
                  <Person name={st.completedByName} />
                ) : (
                  <span className="text-muted">{st.responsibleRole ? 'Nezaznamenáno' : 'systém'}</span>
                )}
              </Fact>
              {st.completedAt && <Fact label="Dokončeno">{formatDateTime(st.completedAt)}</Fact>}
            </>
          ) : state === 'na' ? (
            <Fact label="Stav">
              <span className="text-muted">Pro tento kurz se neuplatní</span>
            </Fact>
          ) : (
            <>
              <Fact label="Termín">
                {st.dueDate ? (
                  <span className={cn(state === 'late' && 'font-semibold text-warn')}>
                    {formatDate(st.dueDate)}
                    {state === 'late' && <span className="sr-only"> (po termínu)</span>}
                  </span>
                ) : (
                  <span className="text-muted">Nezadáno</span>
                )}
              </Fact>
              <Fact label="Řešitel" className="w-56">
                {!st.responsibleRole ? (
                  <span className="text-muted">systém</span>
                ) : canAssign ? (
                  <Select
                    label={`Řešitel – ${label}`}
                    data-agent-confirm={`Hned uloží nového řešitele kroku ${label} (teď: ${st.assigneeName ?? 'nepřiřazeno'}).`}
                    options={options}
                    value={assignee}
                    disabled={assign.isPending}
                    onValueChange={onAssign}
                    className={cn('w-full', state !== 'pending' && assignee === NONE && 'border-caution bg-caution-bg')}
                  />
                ) : (
                  <Person name={st.assigneeName} />
                )}
              </Fact>
            </>
          )}
        </dl>

        {(canComplete || canReopen) && (
          // self-end: the buttons sit on the line of the Termín and Řešitel fields, not between label and field.
          <div className="ml-auto flex items-center gap-2 self-end">
            {canComplete &&
              (refusal ? (
                <Tooltip
                  key="complete-blocked"
                  content={refusal}
                  interactive
                  aria-disabled="true"
                  className={cn(buttonClass(), 'aria-disabled:cursor-not-allowed aria-disabled:opacity-45 aria-disabled:active:scale-100')}
                >
                  <Check aria-hidden size={18} />
                  Hotovo
                </Tooltip>
              ) : (
                <Button key="complete" type="button" variant={open ? 'secondary' : 'primary'} icon={Check} aria-expanded={open} onClick={() => onOpenChange(!open)}>
                  Hotovo
                </Button>
              ))}
            {canReopen &&
              (reopenBlock ? (
                <Tooltip
                  key="reopen-blocked"
                  content={reopenBlock}
                  interactive
                  aria-disabled="true"
                  className={cn(buttonClass({ variant: 'secondary' }), 'aria-disabled:cursor-not-allowed aria-disabled:opacity-45 aria-disabled:active:scale-100')}
                >
                  <Undo2 aria-hidden size={18} />
                  Vrátit zpět
                </Tooltip>
              ) : (
                <Button key="reopen" type="button" variant="secondary" icon={Undo2} aria-haspopup="dialog" onClick={() => setReopening(true)}>
                  Vrátit zpět
                </Button>
              ))}
          </div>
        )}
      </div>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            key="handover"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={reduce ? { duration: 0 } : { duration: 0.22, ease: [0.23, 1, 0.32, 1] }}
            className="overflow-hidden px-5"
          >
            <CompleteForm
              s={s}
              st={st}
              onCancel={() => onOpenChange(false)}
              onDone={() => {
                onOpenChange(false)
                onCompleted()
              }}
            />
          </motion.div>
        )}
      </AnimatePresence>
      {/* Always mounted: after a reopen the step is no longer done, and the dialog still has to play its exit. */}
      <ReopenStepDialog
        open={reopening}
        onOpenChange={setReopening}
        stepLabel={label}
        seriesLabel={`${s.patient.lastName} ${s.patient.firstName} · ${s.code}`}
        onConfirm={confirmReopen}
      />
    </li>
  )
}

const lastHandoverKey = (userId: number | undefined, step: string) => `rt.lastHandover.${userId ?? 0}.${step}`
const readLastHandover = (key: string) => {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

export function CompleteForm({ s, st, onCancel, onDone }: { s: SeriesDetail; st: Step; onCancel: () => void; onDone: () => void }) {
  const { data: me } = useMe()
  const candidates = useCandidates()
  const complete = useCompleteStep()
  const [picked, setPicked] = useState<string | null>(null)
  const label = stepLabel(st)
  const next = nextStep(s, st)
  const people = next ? candidates(next.responsibleRole) : []
  const options = next ? [{ value: NONE, label: 'Bez předání' }, ...people.map((u) => ({ value: String(u.id), label: u.displayName }))] : []
  // Pre-filled so confirming is one click: whoever is already planned for the next step, else the person I last
  // handed this step to, else the only candidate. The person still sees the name and can change it.
  const memoKey = next ? lastHandoverKey(me?.id, next.step) : ''
  const remembered = memoKey ? readLastHandover(memoKey) : null
  const planned = next?.assigneeUserId != null && people.some((u) => u.id === next.assigneeUserId) ? String(next.assigneeUserId) : null
  const suggested =
    planned ?? (remembered && people.some((u) => String(u.id) === remembered) ? remembered : people.length === 1 ? String(people[0].id) : NONE)
  const nextAssignee = picked ?? suggested

  const handoverTo = options.find((o) => o.value === nextAssignee && o.value !== NONE)?.label
  const confirm = () =>
    complete.mutateAsync({ stepId: st.id, nextAssigneeUserId: nextAssignee === NONE ? null : Number(nextAssignee) }).then(
      () => {
        const who = options.find((o) => o.value === nextAssignee && o.value !== NONE)?.label
        if (memoKey) {
          try {
            if (nextAssignee === NONE) localStorage.removeItem(memoKey)
            else localStorage.setItem(memoKey, nextAssignee)
          } catch {
            /* private mode: no memory, the default just falls back */
          }
        }
        toast({ title: `${label}: hotovo`, description: who && next ? `${next.displayName} předáno: ${who}` : undefined, tone: 'ok' })
        onDone()
      },
      (e) => toast({ title: 'Krok se nepodařilo dokončit', description: errorText(e), tone: 'warn' }),
    )

  return (
    <form
      onSubmit={(e) => e.preventDefault()}
      className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-md border border-line bg-surface px-4 py-3 text-body"
    >
      <span className="font-semibold">Dokončit „{label}“.</span>
      {next && (
        <span className="flex items-center gap-2">
          <span className="text-muted">Předat krok {next.displayName}:</span>
          <Select label={`Předat – ${next.displayName}`} options={options} value={nextAssignee} onValueChange={(v) => setPicked(v ?? NONE)} className="w-48" />
        </span>
      )}
      <span className="ml-auto flex gap-2">
        <Button type="button" variant="ghost" size="sm" onClick={onCancel}>
          Zrušit
        </Button>
        <Button
          type="submit"
          size="sm"
          onClick={confirm}
          pendingAnnouncement="Dokončuji krok"
          data-agent-confirm={`Dokončí krok ${label} u ${s.patient.lastName} ${s.patient.firstName} (série ${s.code})${next ? (handoverTo ? ` a předá krok ${next.displayName}: ${handoverTo}` : ` a otevře krok ${next.displayName} bez předání`) : ''}.`}
        >
          Potvrdit
        </Button>
      </span>
    </form>
  )
}
