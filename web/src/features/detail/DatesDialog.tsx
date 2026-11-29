import { useState } from 'react'
import { Button, buttonClass } from '../../components/ui/Button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle, DialogTrigger } from '../../components/ui/Dialog'
import { DatePickerField } from '../../components/ui/DatePicker'
import { Field, FieldDescription, FieldLabel, TextArea } from '../../components/ui/Field'
import { toast } from '../../components/ui/toast'
import { errorText } from '../../ui/errors'
import { formatDate } from '../../ui/format'
import { draftAge, useDraft, type DraftFields } from '../series/drafts'
import { useUpdateSeries, type SeriesDetail } from '../series/queries'

type Form = { ct: string | null; contouring: string | null; start: string | null; note: string }

const fromSeries = (s: SeriesDetail): Form => ({
  ct: s.ctSimulationDate,
  contouring: s.contouringDate,
  start: s.startDate,
  note: s.note ?? '',
})

const toFields = (f: Form): DraftFields => ({ ct: f.ct, contouring: f.contouring, start: f.start, note: f.note })
const fromFields = (d: DraftFields): Form => ({ ct: d.ct ?? null, contouring: d.contouring ?? null, start: d.start ?? null, note: d.note ?? '' })

export function DatesDialog({ s }: { s: SeriesDetail }) {
  const [open, setOpen] = useState(false)
  const [f, setF] = useState<Form>(() => fromSeries(s))
  // savedAt of the draft that was restored when the dialog opened (null: the form shows the series' own dates).
  const [restoredAt, setRestoredAt] = useState<number | null>(null)
  const drafts = useDraft(s.id, 'dates')
  const update = useUpdateSeries()
  const initial = fromSeries(s)
  const isDirty = (x: Form) => (Object.keys(x) as (keyof Form)[]).some((k) => (x[k] || null) !== (initial[k] || null))
  const dirty = isDirty(f)

  const change = (patch: Partial<Form>) => {
    const next = { ...f, ...patch }
    setF(next)
    // A draft exists only while the form differs from the series.
    if (isDirty(next)) drafts.write(toFields(next))
    else drafts.clear()
  }
  const discard = () => {
    drafts.clear()
    setRestoredAt(null)
    setF(fromSeries(s))
  }
  const cancel = () => {
    drafts.clear()
    setOpen(false)
  }

  const save = () =>
    update
      .mutateAsync({
        id: s.id,
        body: { ctSimulationDate: f.ct, contouringDate: f.contouring, startDate: f.start, note: f.note || null, reason: null },
      })
      .then(
        (d) => {
          drafts.clear()
          toast({ title: 'Data série uložena', description: d.recordAndVerifyDate ? `R&V (OVS) ${formatDate(d.recordAndVerifyDate)}` : undefined, tone: 'ok' })
          setOpen(false)
        },
        (e) => toast({ title: 'Data se nepodařilo uložit', description: errorText(e), tone: 'warn' }),
      )

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next) {
          // Closing with Esc or a click outside keeps the input; it comes back here.
          const d = drafts.read()
          setF(d ? fromFields(d.fields) : fromSeries(s))
          setRestoredAt(d?.savedAt ?? null)
        }
        setOpen(next)
      }}
    >
      <DialogTrigger className={buttonClass({ variant: 'ghost', size: 'sm' })}>
        Upravit termíny
      </DialogTrigger>
      <DialogContent size="sm">
        <DialogTitle>Termíny série {s.code}</DialogTitle>
        <DialogDescription>Datum R&amp;V (OVS) se dopočítá jako předchozí pracovní den před zahájením.</DialogDescription>
        <form onSubmit={(e) => e.preventDefault()} className="mt-5 flex flex-col gap-4">
          {restoredAt !== null && (
            <p className="m-0 flex items-center justify-between gap-3 rounded-md bg-info-bg px-3 py-2 text-small text-ink-2">
              <span>Rozepsáno {draftAge(restoredAt)}: vaše zadání je zpátky.</span>
              <Button type="button" variant="ghost" size="sm" onClick={discard}>
                Zahodit
              </Button>
            </p>
          )}
          <Field>
            <FieldLabel>CT simulace</FieldLabel>
            <DatePickerField label="CT simulace" value={f.ct} onValueChange={(v) => change({ ct: v })} />
          </Field>
          <Field>
            <FieldLabel>Zakreslení</FieldLabel>
            <DatePickerField
              label="Zakreslení"
              value={f.contouring}
              onValueChange={(v) => change({ contouring: v })}
              min={f.ct}
              month={f.ct}
            />
            {!f.contouring && <FieldDescription>Bez data zakreslení nejde spočítat termín konturace.</FieldDescription>}
          </Field>
          <Field>
            <FieldLabel>Zahájení</FieldLabel>
            <DatePickerField
              label="Zahájení"
              value={f.start}
              onValueChange={(v) => change({ start: v })}
              min={f.contouring ?? f.ct}
              month={f.contouring ?? f.ct}
            />
          </Field>
          <Field>
            <FieldLabel>Poznámka</FieldLabel>
            <TextArea value={f.note} onValueChange={(v) => change({ note: String(v) })} />
          </Field>
          <DialogFooter className="mt-2">
            <Button type="button" variant="ghost" onClick={cancel}>
              Zrušit
            </Button>
            <Button
              type="submit"
              disabled={!dirty}
              onClick={save}
              data-agent-confirm={`Uloží termíny série ${s.code}${f.start && f.start !== initial.start ? ` – nové datum zahájení ${formatDate(f.start)}` : ''}.`}
            >
              Uložit data
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
