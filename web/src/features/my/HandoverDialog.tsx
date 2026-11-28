import { CheckboxGroup } from '@ui-sdk/react/checkbox'
import { Info, UserPlus } from 'lucide-react'
import { useState } from 'react'
import { api, unwrap } from '../../app/api'
import { useMe } from '../../app/auth'
import { Button, buttonClass } from '../../components/ui/Button'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '../../components/ui/Dialog'
import { Field, FieldDescription, FieldError, FieldLabel, TextInput } from '../../components/ui/Field'
import { Select } from '../../components/ui/Select'
import { toast } from '../../components/ui/toast'
import { cn } from '../../lib/cn'
import { errorText } from '../../ui/errors'
import { formatBirthNumber, formatDateShort } from '../../ui/format'
import { Checkbox } from '../admin/pageKit'
import { useLookups, useSeriesChanged } from '../series/queries'
import { useStepNames, type Task } from './myWork'

/** Hand several of my open steps to a colleague of the same role at once (holiday, sick leave). */
export function HandoverDialog({
  open,
  onOpenChange,
  tasks,
  initial,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  tasks: Task[]
  /** Keys selected on the page; all tasks when empty. */
  initial: string[]
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="lg">
        {open && <HandoverForm tasks={tasks} initial={initial.length ? initial : tasks.map((t) => t.key)} onDone={() => onOpenChange(false)} />}
      </DialogContent>
    </Dialog>
  )
}

const dueText = (t: Task) =>
  t.step.isLate && t.dueIn != null
    ? `po termínu ${-t.dueIn} ${-t.dueIn === 1 ? 'den' : -t.dueIn < 5 ? 'dny' : 'dní'}`
    : t.step.dueDate
      ? `termín ${formatDateShort(t.step.dueDate)}`
      : 'bez termínu'

function HandoverForm({ tasks, initial, onDone }: { tasks: Task[]; initial: string[]; onDone: () => void }) {
  const { data: me } = useMe()
  const { data: lookups } = useLookups()
  const names = useStepNames()
  const changed = useSeriesChanged()
  const [selected, setSelected] = useState<string[]>(initial)
  const [to, setTo] = useState<string | null>(null)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)

  const chosen = tasks.filter((t) => selected.includes(t.key))
  const roles = [...new Set(chosen.map((t) => lookups?.steps.find((d) => d.step === t.step.step)?.responsibleRole ?? null))]
  const role = roles.length === 1 ? roles[0] : null
  const people = (lookups?.users ?? []).filter((u) => u.roleName === role && u.id !== me?.id)
  const target = people.find((u) => String(u.id) === to)
  const late = chosen.filter((t) => t.step.isLate).length
  const what = chosen.length === 1 ? '1 úkol' : chosen.length < 5 ? `${chosen.length} úkoly` : `${chosen.length} úkolů`

  const submit = async () => {
    if (!target || !me) return
    setBusy(true)
    let moved = 0
    const failed: string[] = []
    for (const t of chosen) {
      try {
        const detail = await unwrap(api.GET('/api/series/{id}', { params: { path: { id: t.series.id } } }))
        const steps = detail.steps.filter((x) => x.step === t.step.step && x.status === 'Open' && x.assigneeUserId === me.id)
        for (const st of steps)
          await unwrap(api.POST('/api/steps/{id}/assign', { params: { path: { id: st.id } }, body: { assigneeUserId: target.id, reason: reason.trim() || null } }))
        moved++
      } catch (e) {
        failed.push(`${t.series.lastName} ${t.series.code}: ${errorText(e)}`)
      }
    }
    changed()
    setBusy(false)
    if (moved) toast({ title: `Předáno ${moved} z ${chosen.length}`, description: `${target.displayName} dostane e-mail za každý předaný krok.`, tone: 'ok' })
    if (failed.length) toast({ title: 'Některé úkoly se nepodařilo předat', description: failed.join(' · '), tone: 'warn' })
    if (!failed.length) onDone()
  }

  return (
    <form onSubmit={(e) => e.preventDefault()} className="flex flex-col">
      <DialogTitle>Předat úkoly kolegovi</DialogTitle>
      <DialogDescription>
        Vybrané kroky přejdou na kolegu se stejnou rolí. Termíny zůstávají, změna se zapíše do historie série.
      </DialogDescription>

      <div className="mt-5 flex flex-col gap-4">
        <Field invalid={roles.length > 1}>
          <FieldLabel>Komu předat</FieldLabel>
          <Select
            options={people.map((u) => ({ value: String(u.id), label: `${u.displayName} · ${u.roleDisplayName}` }))}
            value={to}
            onValueChange={setTo}
            placeholder={role ? 'Vyberte kolegu' : 'Nejdřív vyberte úkoly'}
            disabled={!role}
            size="md"
            className="w-full"
          />
          {roles.length > 1 ? (
            <FieldError>Vybrané úkoly patří různým rolím. Předejte je zvlášť.</FieldError>
          ) : (
            <FieldDescription>Nabízí jen uživatele s rolí, která krok dělá.</FieldDescription>
          )}
        </Field>
        <Field>
          <FieldLabel>Důvod (zapíše se do historie série)</FieldLabel>
          <TextInput value={reason} onValueChange={setReason} placeholder="Např. dovolená 30. 11. – 4. 12." />
        </Field>

        <CheckboxGroup value={selected} onValueChange={setSelected} allValues={tasks.map((t) => t.key)} aria-label="Úkoly k předání">
          <div className="flex items-center justify-between pb-2">
            <label className="inline-flex cursor-pointer items-center gap-2 text-label font-semibold text-muted uppercase">
              <Checkbox parent aria-label="Vybrat všechny úkoly" />
              Úkoly k předání · {chosen.length} z {tasks.length}
            </label>
          </div>
          <ul className="m-0 max-h-64 list-none overflow-y-auto rounded-md border border-line p-0">
            {tasks.map((t) => (
              <li key={t.key} className="border-b border-line last:border-b-0">
                <label className="flex cursor-pointer items-center gap-3 px-3 py-2.5 text-body hover:bg-subtle">
                  <Checkbox value={t.key} aria-label={`Předat ${t.series.lastName} ${t.series.firstName} ${t.series.code}`} />
                  <span className="w-44 truncate font-semibold">
                    {t.series.lastName} {t.series.firstName}
                  </span>
                  <span className="w-28 truncate text-small text-muted tabular-nums">{formatBirthNumber(t.series.birthNumber)}</span>
                  <span className="min-w-0 flex-1 truncate text-ink-2">
                    {names(t.step.step)} · {t.series.code}
                  </span>
                  <span className={cn('shrink-0 text-small', t.step.isLate ? 'font-medium text-warn' : 'text-muted')}>{dueText(t)}</span>
                </label>
              </li>
            ))}
          </ul>
        </CheckboxGroup>

        <p className="m-0 flex items-start gap-2.5 rounded-md bg-info-bg px-3 py-2.5 text-small text-ink-2">
          <Info aria-hidden size={16} className="mt-px shrink-0 text-info" />
          <span>
            {target ? `${target.displayName} dostane` : 'Kolega dostane'} e-mail za každý předaný krok a kroky hlášené do ARIA se tam přepíšou.
            {late > 0 && ` ${late === 1 ? '1 vybraný úkol je' : `${late} vybrané úkoly jsou`} už po termínu.`}
          </span>
        </p>
      </div>

      <DialogFooter>
        <DialogClose className={buttonClass({ variant: 'secondary' })}>Zrušit</DialogClose>
        <Button
          type="submit"
          icon={UserPlus}
          disabled={!target || chosen.length === 0 || busy}
          onClick={submit}
          pendingAnnouncement="Předávám úkoly"
          data-agent-confirm={`Předá ${what} uživateli ${target?.displayName ?? '(nevybráno)'} a pošle mu e-maily`}
        >
          Předat {what}
        </Button>
      </DialogFooter>
    </form>
  )
}
