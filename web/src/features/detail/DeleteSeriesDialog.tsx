import { Trash2 } from 'lucide-react'
import { useRef, useState } from 'react'
import { Button, buttonClass } from '../../components/ui/Button'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '../../components/ui/Dialog'
import { Field, FieldDescription, FieldError, FieldLabel, TextArea } from '../../components/ui/Field'
import { SwitchRow } from '../../components/ui/SwitchRow'

/** Same limit as the API (StepService.MaxReasonLength). */
const MAX_REASON = 500

/**
 * „Smazat sérii C1?“ with a required reason (admin, `series.delete`). The series is only flagged deleted and can be
 * restored in Správa → Smazané série; the reason goes to the history. When it is the patient's last live series the
 * dialog offers to delete the patient too. `onConfirm` does the work and closes the dialog.
 */
export function DeleteSeriesDialog({
  open,
  onOpenChange,
  seriesLabel,
  patientLabel,
  canDeletePatient,
  onConfirm,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** E.g. „C1“. */
  seriesLabel: string
  /** E.g. „Novák Jan“. */
  patientLabel: string
  /** True when this is the patient's only live series, so the patient may be deleted with it. */
  canDeletePatient: boolean
  onConfirm: (reason: string, deletePatient: boolean) => Promise<unknown>
}) {
  // Each opening is a new form (empty reason); the old one stays mounted while the dialog plays its exit.
  const [session, setSession] = useState(0)
  const [wasOpen, setWasOpen] = useState(open)
  if (open !== wasOpen) {
    setWasOpen(open)
    if (open) setSession((n) => n + 1)
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="sm">
        <DeleteForm key={session} seriesLabel={seriesLabel} patientLabel={patientLabel} canDeletePatient={canDeletePatient} onConfirm={onConfirm} />
      </DialogContent>
    </Dialog>
  )
}

function DeleteForm({
  seriesLabel,
  patientLabel,
  canDeletePatient,
  onConfirm,
}: {
  seriesLabel: string
  patientLabel: string
  canDeletePatient: boolean
  onConfirm: (reason: string, deletePatient: boolean) => Promise<unknown>
}) {
  const [reason, setReason] = useState('')
  const [deletePatient, setDeletePatient] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const field = useRef<HTMLTextAreaElement>(null)

  const submit = () => {
    const text = reason.trim()
    if (!text) {
      setError('Napište důvod smazání.')
      field.current?.focus()
      return
    }
    // The caller reports a failure (toast) and closes the dialog; nothing to show here.
    return onConfirm(text, deletePatient).catch(() => undefined)
  }

  return (
    <form onSubmit={(e) => e.preventDefault()} className="flex flex-col">
      <DialogTitle>Smazat sérii {seriesLabel}?</DialogTitle>
      <DialogDescription>{patientLabel}</DialogDescription>

      <div className="mt-5 flex flex-col gap-4">
        <p className="m-0 text-body text-ink-2">
          Série zmizí ze seznamů a statistik. Data zůstanou uložená, správce sérii může obnovit ve Správě → Smazané série.
        </p>
        <Field invalid={error ? true : undefined}>
          <FieldLabel>Důvod</FieldLabel>
          <TextArea
            ref={field}
            aria-required="true"
            maxLength={MAX_REASON}
            value={reason}
            placeholder="Např. série založená omylem"
            onValueChange={(v) => {
              setReason(String(v))
              if (error) setError(null)
            }}
          />
          {error ? <FieldError match>{error}</FieldError> : <FieldDescription>Zapíše se do historie.</FieldDescription>}
        </Field>
        {canDeletePatient && (
          <SwitchRow
            checked={deletePatient}
            onCheckedChange={setDeletePatient}
            label="Smazat i pacienta"
            hint="Pacient nemá další série; jeho rodné číslo se uvolní pro nový záznam."
          />
        )}
      </div>

      <DialogFooter>
        <DialogClose className={buttonClass({ variant: 'secondary' })}>Zrušit</DialogClose>
        <Button
          type="submit"
          icon={Trash2}
          onClick={submit}
          pendingAnnouncement="Mažu sérii"
          data-agent-confirm={`Smaže sérii ${seriesLabel} (pacient: ${patientLabel})${deletePatient ? ' i s pacientem' : ''} a zapíše důvod do historie; správce ji může obnovit.`}
        >
          Smazat sérii
        </Button>
      </DialogFooter>
    </form>
  )
}
