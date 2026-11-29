import { Check } from 'lucide-react'
import { useState } from 'react'
import { useMe } from '../../app/auth'
import { Button, buttonClass } from '../../components/ui/Button'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '../../components/ui/Dialog'
import { Field, FieldDescription, FieldLabel } from '../../components/ui/Field'
import { Select } from '../../components/ui/Select'
import { toast } from '../../components/ui/toast'
import { errorText } from '../../ui/errors'
import { formatBirthNumber } from '../../ui/format'
import { ErrorBox } from '../../ui/States'
import { useCompleteStep, useLookups, useSeriesDetail } from '../series/queries'
import { NO_HANDOVER, startsSoonHint, useHandoverDefault } from '../series/handover'
import { completeRefusal } from '../series/steps'
import { useStepNames, type Task } from './myWork'

const NONE = NO_HANDOVER

/** „Hotovo“ from a task row: completes the user's open step and optionally hands the next step over. */
export function CompleteTaskDialog({ task, onClose }: { task: Task | null; onClose: () => void }) {
  return (
    <Dialog open={task !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent>{task && <CompleteForm key={task.key} task={task} onDone={onClose} />}</DialogContent>
    </Dialog>
  )
}

function CompleteForm({ task, onDone }: { task: Task; onDone: () => void }) {
  const { data: me } = useMe()
  const { data: lookups } = useLookups()
  const names = useStepNames()
  const detail = useSeriesDetail(task.series.id)
  const complete = useCompleteStep()
  const [picked, setPicked] = useState<string | null>(null)

  const name = names(task.step.step)
  const s = task.series
  const mine = detail.data?.steps.filter((x) => x.step === task.step.step && x.status === 'Open' && x.assigneeUserId === me?.id) ?? []
  const first = mine[0]
  const next = first ? detail.data?.steps.find((x) => x.order > first.order && x.status === 'Pending' && x.responsibleRole) : undefined
  const people = next ? (lookups?.users.filter((u) => u.roleName === next.responsibleRole) ?? []) : []
  const options = [{ value: NONE, label: 'Bez předání' }, ...people.map((u) => ({ value: String(u.id), label: u.displayName }))]
  const { suggested, remember } = useHandoverDefault(next, people)
  const nextAssignee = picked ?? suggested
  const soon = next && nextAssignee === NONE ? startsSoonHint(s) : null
  const refusal = completeRefusal(me, first?.responsibleRole ?? null, name)
  const gone = detail.data && mine.length === 0

  const confirm = async () => {
    const target = nextAssignee === NONE ? null : Number(nextAssignee)
    try {
      for (const [i, st] of mine.entries())
        await complete.mutateAsync({ stepId: st.id, nextAssigneeUserId: i === mine.length - 1 ? target : null })
      remember(nextAssignee)
      const who = options.find((o) => o.value === nextAssignee && o.value !== NONE)?.label
      toast({ title: `${name}: hotovo`, description: who && next ? `${next.displayName} předáno: ${who}` : `${s.lastName} ${s.firstName} · ${s.code}`, tone: 'ok' })
      onDone()
    } catch (e) {
      toast({ title: 'Krok se nepodařilo dokončit', description: errorText(e), tone: 'warn' })
    }
  }

  return (
    <form onSubmit={(e) => e.preventDefault()} className="flex flex-col">
      <DialogTitle>Hotovo: {name}</DialogTitle>
      <DialogDescription>
        {s.lastName} {s.firstName} · {formatBirthNumber(s.birthNumber)} · série {s.code}
      </DialogDescription>

      <div className="mt-5 flex flex-col gap-4">
        {detail.error && <ErrorBox error={detail.error} />}
        {gone && <p className="m-0 text-body text-ink-2">Krok už není otevřený nebo ho mezitím převzal někdo jiný.</p>}
        {refusal && first && <p className="m-0 text-body text-warn">{refusal}</p>}
        {next ? (
          <Field>
            <FieldLabel>Předat krok {next.displayName}</FieldLabel>
            <Select options={options} value={nextAssignee} onValueChange={(v) => setPicked(v ?? NONE)} size="md" className="w-full" />
            {soon && <p className="m-0 rounded-md bg-warn-bg px-3 py-2 text-small text-warn">{soon}</p>}
            <FieldDescription>
              {nextAssignee === NONE
                ? `${next.displayName} zůstane bez řešitele, nikomu nepřijde e-mail.`
                : next.isReportedToAria
                  ? 'Kolega dostane e-mail a změna řešitele odejde do ARIA.'
                  : 'Kolega dostane e-mail s předáním.'}
            </FieldDescription>
          </Field>
        ) : (
          detail.data && !gone && <p className="m-0 text-body text-ink-2">Po tomto kroku už série nečeká na další předání.</p>
        )}
      </div>

      <DialogFooter>
        <DialogClose className={buttonClass({ variant: 'secondary' })}>Zrušit</DialogClose>
        <Button
          type="submit"
          icon={Check}
          disabled={!first || !!refusal || complete.isPending}
          onClick={confirm}
          pendingAnnouncement="Dokončuji krok"
          data-agent-confirm={`Dokončí krok ${name} u ${s.lastName} ${s.firstName}${next ? (nextAssignee === NONE ? ` a nechá krok ${next.displayName} bez řešitele${soon ? ` (${soon.replace('.', '')})` : ''}` : ` a předá krok ${next.displayName}: ${options.find((o) => o.value === nextAssignee)?.label}`) : ''}`}
        >
          Potvrdit hotovo
        </Button>
      </DialogFooter>
    </form>
  )
}
