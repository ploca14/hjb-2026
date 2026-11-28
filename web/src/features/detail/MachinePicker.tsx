import { useState } from 'react'
import type { Schemas } from '../../app/api'
import { useMe } from '../../app/auth'
import { Button, buttonClass } from '../../components/ui/Button'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '../../components/ui/Dialog'
import { Field, FieldLabel, TextInput } from '../../components/ui/Field'
import { Select } from '../../components/ui/Select'
import { toast } from '../../components/ui/toast'
import { errorText } from '../../ui/errors'
import { useLookups, useUpdateCourse, type SeriesDetail } from '../series/queries'

type Course = Schemas['CourseDto']

/**
 * Who the server notifies about the move (CONTRACTS.md § 6): the Planning assignee, else whoever completed Planning;
 * never the person moving it. Null = nobody.
 */
function plannerToNotify(s: SeriesDetail, me: Schemas['MeDto'] | null | undefined): string | null {
  const planning = s.steps.find((x) => x.step === 'Planning')
  if (!planning) return null
  if (planning.assigneeUserId !== null) return planning.assigneeUserId === me?.id ? null : planning.assigneeName
  return planning.completedByName && planning.completedByName !== me?.displayName ? planning.completedByName : null
}

/**
 * The course's treatment machine, changeable while the series runs (a breakdown, a freed slot). Picking another machine
 * asks first, with an optional reason that goes into the series history with the change (CourseUpdated) and to the
 * planning physicist's notification.
 */
export function MachinePicker({ c, s }: { c: Course; s: SeriesDetail }) {
  const { data: lookups } = useLookups()
  const { data: me } = useMe()
  const planner = plannerToNotify(s, me)
  const update = useUpdateCourse()
  const [target, setTarget] = useState<{ id: number; name: string } | null>(null)
  const [reason, setReason] = useState('')

  // Active machines, plus the current one even if it has since been retired, so the field never shows blank.
  const options = (lookups?.machines ?? [])
    .filter((m) => m.isActive || m.id === c.machineId)
    .map((m) => ({ value: String(m.id), label: m.name }))

  // The value stays the course's machine until the dialog's move succeeds and the detail refetches.
  const ask = (value: string | null, details: { cancel: () => void }) => {
    details.cancel()
    const id = value ? Number(value) : null
    if (id === null || id === c.machineId) return
    setReason('')
    setTarget({ id, name: options.find((o) => o.value === value)?.label ?? '' })
  }

  const move = () => {
    if (!target) return
    update
      .mutateAsync({
        id: c.id,
        body: {
          siteId: c.siteId,
          techniqueId: c.techniqueId,
          machineId: target.id,
          isPlanned: c.isPlanned,
          isVerified: c.isVerified,
          isActive: c.isActive,
          note: c.note,
          reason: reason.trim() || null,
        },
      })
      .then(
        () => {
          toast({ title: `Kurz ${c.code} jde na ${target.name}`, tone: 'ok' })
          setTarget(null)
        },
        (e) => toast({ title: 'Přístroj se nepodařilo změnit', description: errorText(e), tone: 'warn' }),
      )
  }

  return (
    <>
      {/* The row selects its course on click; the picker is its own control. */}
      <span onClick={(e) => e.stopPropagation()} className="contents">
        <Select
          label={`Přístroj kurzu ${c.code}`}
          placeholder="Přístroj"
          options={options}
          value={c.machineId !== null ? String(c.machineId) : null}
          onValueChange={ask}
          disabled={update.isPending}
        />
      </span>
      <Dialog open={target !== null} onOpenChange={(open) => !open && !update.isPending && setTarget(null)}>
        <DialogContent size="sm">
          <DialogTitle>
            Přesunout kurz {c.code} na {target?.name}?
          </DialogTitle>
          <DialogDescription>
            {c.machineName ? `Teď jde na ${c.machineName}. ` : ''}Změna se zapíše do historie série
            {planner ? ` a plánující fyzik ${planner} dostane upozornění.` : '.'}
          </DialogDescription>
          <form
            className="mt-4 flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault()
              move()
            }}
          >
            <Field>
              <FieldLabel>Důvod (nepovinné)</FieldLabel>
              <TextInput autoFocus placeholder="např. porucha přístroje, volná kapacita" value={reason} onValueChange={(v) => setReason(String(v))} />
            </Field>
            <DialogFooter>
              <DialogClose className={buttonClass({ variant: 'secondary' })}>Zrušit</DialogClose>
              <Button type="submit" disabled={update.isPending} data-agent-confirm={`Přesune kurz ${c.code} na ${target?.name}.`}>
                Přesunout na {target?.name}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  )
}
