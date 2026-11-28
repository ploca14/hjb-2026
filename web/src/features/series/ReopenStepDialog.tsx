import { Undo2 } from 'lucide-react'
import { useRef, useState } from 'react'
import { Button, buttonClass } from '../../components/ui/Button'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '../../components/ui/Dialog'
import { Field, FieldDescription, FieldError, FieldLabel, TextArea } from '../../components/ui/Field'

/** Same limit as the API (StepService.MaxReasonLength). */
const MAX_REASON = 500

/**
 * „Vrátit krok X zpět?“ with a required reason: undoes a mistaken Hotovo. Shared by the kanban (a card dragged one
 * column back) and the series detail (Vrátit zpět on the last done step). `onConfirm` does the work and closes it;
 * while it runs the button shows a spinner.
 */
export function ReopenStepDialog({
  open,
  onOpenChange,
  stepLabel,
  seriesLabel,
  onConfirm,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** E.g. „Plánování“ or „Ověření (QA) C1.2“. */
  stepLabel: string
  /** E.g. „Novák Jan · C1“. */
  seriesLabel: string
  onConfirm: (reason: string) => Promise<unknown>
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
        <ReopenForm key={session} stepLabel={stepLabel} seriesLabel={seriesLabel} onConfirm={onConfirm} />
      </DialogContent>
    </Dialog>
  )
}

function ReopenForm({ stepLabel, seriesLabel, onConfirm }: { stepLabel: string; seriesLabel: string; onConfirm: (reason: string) => Promise<unknown> }) {
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)
  const field = useRef<HTMLTextAreaElement>(null)

  const submit = () => {
    const text = reason.trim()
    if (!text) {
      setError('Napište důvod, proč krok vracíte.')
      field.current?.focus()
      return
    }
    // The caller reports a failure (toast) and closes the dialog; nothing to show here.
    return onConfirm(text).catch(() => undefined)
  }

  return (
    <form onSubmit={(e) => e.preventDefault()} className="flex flex-col">
      <DialogTitle>Vrátit krok {stepLabel} zpět?</DialogTitle>
      <DialogDescription>{seriesLabel}</DialogDescription>

      <div className="mt-5 flex flex-col gap-4">
        <p className="m-0 text-body text-ink-2">
          Krok se znovu otevře a krok po něm počká, než ho znovu dokončíte. Řešitelé zůstávají.
        </p>
        <Field invalid={error ? true : undefined}>
          <FieldLabel>Důvod</FieldLabel>
          <TextArea
            ref={field}
            aria-required="true"
            maxLength={MAX_REASON}
            value={reason}
            placeholder="Např. Hotovo kliknuto omylem"
            onValueChange={(v) => {
              setReason(String(v))
              if (error) setError(null)
            }}
          />
          {error ? <FieldError match>{error}</FieldError> : <FieldDescription>Zapíše se do historie série.</FieldDescription>}
        </Field>
      </div>

      <DialogFooter>
        <DialogClose className={buttonClass({ variant: 'secondary' })}>Zrušit</DialogClose>
        <Button
          type="submit"
          icon={Undo2}
          onClick={submit}
          pendingAnnouncement="Vracím krok"
          data-agent-confirm={`Vrátí krok ${stepLabel} zpět (${seriesLabel})`}
        >
          Vrátit krok
        </Button>
      </DialogFooter>
    </form>
  )
}
