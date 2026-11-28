import { useState } from 'react'
import { Button, buttonClass } from '../../components/ui/Button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle, DialogTrigger } from '../../components/ui/Dialog'
import { DatePickerField } from '../../components/ui/DatePicker'
import { Field, FieldDescription, FieldLabel, TextArea } from '../../components/ui/Field'
import { toast } from '../../components/ui/toast'
import { errorText } from '../../ui/errors'
import { formatDate } from '../../ui/format'
import { useUpdateSeries, type SeriesDetail } from '../series/queries'

type Form = { ct: string | null; contouring: string | null; start: string | null; note: string }

const fromSeries = (s: SeriesDetail): Form => ({
  ct: s.ctSimulationDate,
  contouring: s.contouringDate,
  start: s.startDate,
  note: s.note ?? '',
})

export function DatesDialog({ s }: { s: SeriesDetail }) {
  const [open, setOpen] = useState(false)
  const [f, setF] = useState<Form>(() => fromSeries(s))
  const update = useUpdateSeries()
  const initial = fromSeries(s)
  const dirty = (Object.keys(f) as (keyof Form)[]).some((k) => (f[k] || null) !== (initial[k] || null))

  const save = () =>
    update
      .mutateAsync({
        id: s.id,
        body: { ctSimulationDate: f.ct, contouringDate: f.contouring, startDate: f.start, note: f.note || null, reason: null },
      })
      .then(
        (d) => {
          toast({ title: 'Data série uložena', description: d.recordAndVerifyDate ? `R&V (OVS) ${formatDate(d.recordAndVerifyDate)}` : undefined, tone: 'ok' })
          setOpen(false)
        },
        (e) => toast({ title: 'Data se nepodařilo uložit', description: errorText(e), tone: 'warn' }),
      )

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next) setF(fromSeries(s))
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
          <Field>
            <FieldLabel>CT simulace</FieldLabel>
            <DatePickerField label="CT simulace" value={f.ct} onValueChange={(v) => setF({ ...f, ct: v })} />
          </Field>
          <Field>
            <FieldLabel>Zakreslení</FieldLabel>
            <DatePickerField
              label="Zakreslení"
              value={f.contouring}
              onValueChange={(v) => setF({ ...f, contouring: v })}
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
              onValueChange={(v) => setF({ ...f, start: v })}
              min={f.contouring ?? f.ct}
              month={f.contouring ?? f.ct}
            />
          </Field>
          <Field>
            <FieldLabel>Poznámka</FieldLabel>
            <TextArea value={f.note} onValueChange={(v) => setF({ ...f, note: String(v) })} />
          </Field>
          <DialogFooter className="mt-2">
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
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
