import { Check } from 'lucide-react'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { useState } from 'react'
import type { Schemas } from '../../app/api'
import { useHasPermission, useMe } from '../../app/auth'
import { P } from '../../app/permissions'
import { StatusPill } from '../../components/detail/StatusPill'
import { chipLook, stepLabel, stepState } from '../../components/detail/stepState'
import { Avatar } from '../../components/ui/Avatar'
import { Button, buttonClass } from '../../components/ui/Button'
import { InfoHint } from '../../components/ui/InfoHint'
import { Select } from '../../components/ui/Select'
import { toast } from '../../components/ui/toast'
import { Tooltip } from '../../components/ui/Tooltip'
import { cn } from '../../lib/cn'
import { errorText } from '../../ui/errors'
import { formatDate, formatDateTime, roleLabel } from '../../ui/format'
import { useAssignStep, useCompleteStep, useLookups, type SeriesDetail } from '../series/queries'
import { completeRefusal } from '../series/steps'
import { Card, CardHeader } from './Card'
import { ContoursLink } from './contours/ContoursLink'
import { sectionId } from './DetailTree'

type Step = Schemas['StepDto']

const NONE = 'none'

/** The step that opens after `st` is completed and gets a hand-over (same rule as before: next pending step with a role). */
const nextStep = (s: SeriesDetail, st: Step) => s.steps.find((x) => x.order > st.order && x.status === 'Pending' && x.responsibleRole)

function useCandidates() {
  const { data: lookups } = useLookups()
  return (role: string | null) => lookups?.users.filter((u) => u.roleName === role) ?? []
}

// Narrow card: step and status on the first line, due date, assignee and action on the second. Wide card: one row.
const grid = cn(
  "grid-cols-[1.75rem_minmax(0,1fr)_auto] items-center gap-x-3 [grid-template-areas:'chip_name_status'_'._meta_action']",
  "@[50rem]:grid-cols-[1.75rem_minmax(0,1fr)_7.5rem_5.5rem_11rem_6rem] @[50rem]:[grid-template-areas:'chip_name_status_due_who_action']",
)

export function StepTimeline({
  s,
  completing,
  onCompletingChange,
  contoursCourseId,
}: {
  s: SeriesDetail
  completing: number | null
  onCompletingChange: (stepId: number | null) => void
  /** The course whose contours the Konturace row opens. */
  contoursCourseId: number | null
}) {
  return (
    <Card id={sectionId.steps} aria-labelledby="steps-title" className="@container scroll-mt-6">
      <CardHeader
        id="steps-title"
        title={`Průběh série ${s.code}`}
        meta={`${s.steps.filter((x) => x.status === 'Done').length} z ${s.steps.filter((x) => x.status !== 'NotApplicable').length} hotovo`}
      />
      <div aria-hidden className={cn('hidden px-5 pb-1 text-label font-semibold text-muted uppercase @[50rem]:grid', grid)}>
        <span className="[grid-area:name]">Krok</span>
        <span className="[grid-area:status]">Stav</span>
        <span className="[grid-area:due]">Termín</span>
        <span className="[grid-area:who]">Řešitel</span>
      </div>
      <ol className="relative m-0 list-none p-0 pb-2">
        {s.steps.map((st) => (
          <StepRow
            key={st.id}
            s={s}
            st={st}
            open={completing === st.id}
            onOpenChange={(open) => onCompletingChange(open ? st.id : null)}
            contoursCourseId={st.step === 'Contouring' ? contoursCourseId : null}
          />
        ))}
      </ol>
    </Card>
  )
}

function StepRow({
  s,
  st,
  open,
  onOpenChange,
  contoursCourseId,
}: {
  s: SeriesDetail
  st: Step
  open: boolean
  onOpenChange: (open: boolean) => void
  contoursCourseId: number | null
}) {
  const { data: me } = useMe()
  const has = useHasPermission()
  const candidates = useCandidates()
  const assign = useAssignStep()
  const [optimistic, setOptimistic] = useState<string | null>(null)
  const reduce = useReducedMotion()

  const state = stepState(st)
  const label = stepLabel(st)
  const editable = st.status === 'Open' || st.status === 'Pending'
  const canAssign = has(P.seriesAssign) && !!st.responsibleRole && editable
  const refusal = completeRefusal(me, st.responsibleRole, st.displayName)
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

  const sub = [
    st.responsibleRole ? (roleLabel[st.responsibleRole] ?? st.responsibleRole) : 'systém',
    st.isReportedToAria && 'hlásí se do ARIA',
    st.completedAt && `dokončeno ${formatDateTime(st.completedAt)}${st.completedByName ? `, ${st.completedByName}` : ''}`,
  ].filter(Boolean)

  return (
    <li
      id={`step-${st.id}`}
      data-step={st.step}
      data-state={state}
      className={cn(
        'relative scroll-mt-24 px-5 transition-colors duration-300 ease-(--ease-out) motion-reduce:transition-none',
        'before:absolute before:top-0 before:bottom-0 before:left-[33px] before:w-px before:bg-line first:before:top-7 last:before:bottom-auto last:before:h-7',
        (state === 'current' || state === 'late') && 'bg-canvas/70 after:absolute after:inset-y-1.5 after:left-0 after:w-[3px] after:rounded-r-full',
        state === 'current' && 'after:bg-brand',
        state === 'late' && 'after:bg-warn',
      )}
    >
      <div className={cn('grid gap-y-1.5 py-2.5', grid)}>
        <span
          aria-hidden
          className={cn(
            'relative z-10 inline-flex [grid-area:chip] size-7 items-center justify-center rounded-sm text-small tabular-nums transition-colors duration-300 ease-(--ease-out) motion-reduce:transition-none',
            chipLook[state],
          )}
        >
          {state === 'done' ? <Check size={15} strokeWidth={2.5} /> : st.shortCode}
        </span>
        <div className="min-w-0 [grid-area:name]">
          <div className={cn('flex min-w-0 items-center gap-1 text-body font-semibold', state === 'na' && 'font-medium text-muted')}>
            <span className="truncate">
              <span className="sr-only">{st.shortCode} · </span>
              {label}
            </span>
            {st.step === 'Verification' && (
              <InfoHint label={label}>
                Ověření plánu fyzikem, pro každý kurz zvlášť. Nevztahuje se, když technika ověření nevyžaduje.
              </InfoHint>
            )}
            {contoursCourseId !== null && <ContoursLink courseId={contoursCourseId} code={s.courses.find((c) => c.id === contoursCourseId)?.code} />}
          </div>
          <div className="truncate text-caption text-muted">{sub.join(' · ')}</div>
        </div>
        <div className="justify-self-end [grid-area:status] @[50rem]:justify-self-start">
          <StatusPill state={state} />
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1.5 [grid-area:meta] @[50rem]:contents">
          <div className={cn('text-small tabular-nums @[50rem]:[grid-area:due]', state === 'late' ? 'font-semibold text-warn' : 'text-ink-2')}>
            {st.dueDate ? (
              <>
                <span className="sr-only">Termín </span>
                {formatDate(st.dueDate)}
              </>
            ) : (
              <span className="text-muted">–</span>
            )}
          </div>
          <div className="min-w-0 @[50rem]:[grid-area:who]">
            {st.responsibleRole && editable ? (
              <Select
                label={`Řešitel – ${label}`}
                options={options}
                value={assignee}
                disabled={!canAssign || assign.isPending}
                onValueChange={onAssign}
                className={cn('w-52 @[50rem]:w-full', state !== 'pending' && assignee === NONE && 'border-caution bg-caution-bg')}
              />
            ) : (
              <span className="inline-flex min-w-0 items-center gap-2 text-small">
                {st.assigneeName || st.completedByName ? (
                  <>
                    <Avatar name={st.assigneeName ?? st.completedByName} />
                    <span className="truncate">{st.assigneeName ?? st.completedByName}</span>
                  </>
                ) : (
                  <span className="text-muted">–</span>
                )}
              </span>
            )}
          </div>
        </div>
        <div className="flex justify-end [grid-area:action]">
          {st.status === 'Open' && st.responsibleRole && (
            refusal ? (
              <Tooltip
                content={refusal}
                render={<button type="button" />}
                aria-disabled="true"
                className={cn(buttonClass({ size: 'sm' }), 'aria-disabled:cursor-not-allowed aria-disabled:opacity-45 aria-disabled:active:scale-100')}
              >
                <Check aria-hidden size={16} />
                Hotovo
              </Tooltip>
            ) : (
              <Button size="sm" variant={open ? 'secondary' : 'primary'} icon={Check} aria-expanded={open} onClick={() => onOpenChange(!open)}>
                Hotovo
              </Button>
            )
          )}
        </div>
      </div>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            key="handover"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={reduce ? { duration: 0 } : { duration: 0.22, ease: [0.23, 1, 0.32, 1] }}
            className="overflow-hidden pl-10"
          >
            <CompleteForm s={s} st={st} onDone={() => onOpenChange(false)} />
          </motion.div>
        )}
      </AnimatePresence>
    </li>
  )
}

function CompleteForm({ s, st, onDone }: { s: SeriesDetail; st: Step; onDone: () => void }) {
  const candidates = useCandidates()
  const complete = useCompleteStep()
  const [nextAssignee, setNextAssignee] = useState<string>(NONE)
  const label = stepLabel(st)
  const next = nextStep(s, st)
  const options = next
    ? [{ value: NONE, label: 'Bez předání' }, ...candidates(next.responsibleRole).map((u) => ({ value: String(u.id), label: u.displayName }))]
    : []

  const confirm = () =>
    complete.mutateAsync({ stepId: st.id, nextAssigneeUserId: nextAssignee === NONE ? null : Number(nextAssignee) }).then(
      () => {
        const who = options.find((o) => o.value === nextAssignee && o.value !== NONE)?.label
        toast({ title: `${label}: hotovo`, description: who && next ? `${next.displayName} předáno: ${who}` : undefined, tone: 'ok' })
        onDone()
      },
      (e) => toast({ title: 'Krok se nepodařilo dokončit', description: errorText(e), tone: 'warn' }),
    )

  return (
    <form
      onSubmit={(e) => e.preventDefault()}
      className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-md border border-line bg-surface px-4 py-3 text-body"
    >
      <span className="font-semibold">Dokončit „{label}“.</span>
      {next && (
        <span className="flex items-center gap-2">
          <span className="text-muted">Předat krok {next.displayName}:</span>
          <Select label={`Předat – ${next.displayName}`} options={options} value={nextAssignee} onValueChange={(v) => setNextAssignee(v ?? NONE)} className="w-52" />
        </span>
      )}
      <span className="ml-auto flex gap-2">
        <Button type="button" variant="ghost" size="sm" onClick={onDone}>
          Zrušit
        </Button>
        <Button type="submit" size="sm" onClick={confirm} pendingAnnouncement="Dokončuji krok">
          Potvrdit
        </Button>
      </span>
    </form>
  )
}
