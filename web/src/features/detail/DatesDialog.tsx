import { useState } from 'react'
import { api, ApiError, unwrap } from '../../app/api'
import { Button, buttonClass } from '../../components/ui/Button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle, DialogTrigger } from '../../components/ui/Dialog'
import { DatePickerField } from '../../components/ui/DatePicker'
import { Field, FieldDescription, FieldLabel, TextArea } from '../../components/ui/Field'
import { toast } from '../../components/ui/toast'
import { errorText } from '../../ui/errors'
import { formatDate } from '../../ui/format'
import { useSeriesChanged, useUpdateSeries, type SeriesDetail } from '../series/queries'
import { EditConflict } from './EditConflict'
import { mergeTouched } from './mergeTouched'

type Form = { ct: string | null; contouring: string | null; start: string | null; note: string }

const fromSeries = (s: SeriesDetail): Form => ({
  ct: s.ctSimulationDate,
  contouring: s.contouringDate,
  start: s.startDate,
  note: s.note ?? '',
})

/** What the form was opened from: the series' values and its `version` at that moment, never read live from props at submit. */
type Snapshot = { form: Form; version: string }
const snapshotOf = (s: SeriesDetail): Snapshot => ({ form: fromSeries(s), version: s.version })

export function DatesDialog({ s }: { s: SeriesDetail }) {
  const [open, setOpen] = useState(false)
  const [snap, setSnap] = useState<Snapshot>(() => snapshotOf(s))
  const [f, setF] = useState<Form>(() => snap.form)
  const [conflict, setConflict] = useState<ApiError | null>(null)
  const [busy, setBusy] = useState(false)
  const update = useUpdateSeries()
  const changed = useSeriesChanged()
  const initial = snap.form
  const dirty = (Object.keys(f) as (keyof Form)[]).some((k) => (f[k] || null) !== (initial[k] || null))

  const send = (form: Form, version: string) =>
    update.mutateAsync({
      id: s.id,
      body: { ctSimulationDate: form.ct, contouringDate: form.contouring, startDate: form.start, note: form.note || null, reason: null, version },
    })

  const saved = (d: SeriesDetail) => {
    toast({ title: 'Data série uložena', description: d.recordAndVerifyDate ? `R&V (OVS) ${formatDate(d.recordAndVerifyDate)}` : undefined, tone: 'ok' })
    setOpen(false)
  }

  const save = () => {
    setConflict(null)
    return send(f, snap.version).then(saved, (e) =>
      e instanceof ApiError && e.isConflict ? setConflict(e) : toast({ title: 'Data se nepodařilo uložit', description: errorText(e), tone: 'warn' }),
    )
  }

  /** The series as it is now, shown to the page too; the form merges it with what was typed. */
  const readFresh = async () => {
    const fresh = await unwrap(api.GET('/api/series/{id}', { params: { path: { id: s.id } } }))
    changed(fresh)
    return fresh
  }

  // „Načíst znovu“: untouched fields follow the colleague's save, the typed ones stay, and the next save carries the fresh version.
  const reload = async () => {
    setBusy(true)
    try {
      const fresh = await readFresh()
      setF(mergeTouched(snap.form, f, fromSeries(fresh)))
      setSnap(snapshotOf(fresh))
      setConflict(null)
    } catch (e) {
      toast({ title: 'Série se nepodařilo načíst', description: errorText(e), tone: 'warn' })
    } finally {
      setBusy(false)
    }
  }

  // „Přesto uložit“: the same merge, sent at once with the fresh version.
  const overwrite = async () => {
    setBusy(true)
    try {
      const fresh = await readFresh()
      const merged = mergeTouched(snap.form, f, fromSeries(fresh))
      try {
        saved(await send(merged, fresh.version))
      } catch (e) {
        if (e instanceof ApiError && e.isConflict) {
          setF(merged)
          setSnap(snapshotOf(fresh))
          setConflict(e)
        } else toast({ title: 'Data se nepodařilo uložit', description: errorText(e), tone: 'warn' })
      }
    } catch (e) {
      toast({ title: 'Série se nepodařilo načíst', description: errorText(e), tone: 'warn' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next) {
          const fresh = snapshotOf(s)
          setSnap(fresh)
          setF(fresh.form)
          setConflict(null)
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
          {conflict && (
            <EditConflict
              error={conflict}
              busy={busy || update.isPending}
              onReload={reload}
              onOverwrite={overwrite}
              overwriteConfirm={`Uloží termíny série ${s.code} i přesto, že je mezitím změnil ${conflict.changedBy ?? 'někdo jiný'}.`}
            />
          )}
          <DialogFooter className="mt-2">
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
              Zrušit
            </Button>
            <Button
              type="submit"
              disabled={!dirty || busy || conflict !== null}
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
