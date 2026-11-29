import { useState } from 'react'
import { api, unwrap } from '../../app/api'
import { Button, buttonClass } from '../../components/ui/Button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle, DialogTrigger } from '../../components/ui/Dialog'
import { DatePickerField } from '../../components/ui/DatePicker'
import { Field, FieldDescription, FieldLabel, TextArea } from '../../components/ui/Field'
import { toast } from '../../components/ui/toast'
import { errorText } from '../../ui/errors'
import { formatDate } from '../../ui/format'
import { draftAge, useDraft, type DraftFields } from '../series/drafts'
import { useSeriesChanged, useUpdateSeries, type SeriesDetail } from '../series/queries'

type Form = { ct: string | null; contouring: string | null; start: string | null; note: string }
type Key = keyof Form
const KEYS: Key[] = ['ct', 'contouring', 'start', 'note']
const LABEL: Record<Key, string> = { ct: 'CT simulace', contouring: 'Zakreslení', start: 'Zahájení', note: 'Poznámka' }

const fromSeries = (s: Pick<SeriesDetail, 'ctSimulationDate' | 'contouringDate' | 'startDate' | 'note'>): Form => ({
  ct: s.ctSimulationDate,
  contouring: s.contouringDate,
  start: s.startDate,
  note: s.note ?? '',
})
const same = (a: Form[Key], b: Form[Key]) => (a || null) === (b || null)
const show = (k: Key, v: Form[Key]) => (v ? (k === 'note' ? String(v) : formatDate(String(v))) : 'nezadáno')

/** The draft keeps what the person typed and the series values it was typed against (`base:`), so a restore can tell what they changed. */
const toFields = (f: Form, base: Form): DraftFields =>
  Object.fromEntries(KEYS.flatMap((k) => [[k, f[k]], [`base:${k}`, base[k]]] as const))
const fromFields = (d: DraftFields): { f: Form; base: Form } => {
  const pick = (prefix: string): Form => ({ ct: d[`${prefix}ct`] ?? null, contouring: d[`${prefix}contouring`] ?? null, start: d[`${prefix}start`] ?? null, note: d[`${prefix}note`] ?? '' })
  return { f: pick(''), base: pick('base:') }
}

export function DatesDialog({ s }: { s: SeriesDetail }) {
  const [open, setOpen] = useState(false)
  const [f, setF] = useState<Form>(() => fromSeries(s))
  // The series values the form was started from. A field the person changed whose series value has moved since is a conflict.
  const [base, setBase] = useState<Form>(() => fromSeries(s))
  // savedAt of the draft that was restored when the dialog opened (null: the form shows the series' own dates).
  const [restoredAt, setRestoredAt] = useState<number | null>(null)
  const [checking, setChecking] = useState(false)
  const drafts = useDraft(s.id, 'dates')
  const update = useUpdateSeries()
  const changed = useSeriesChanged()
  const current = fromSeries(s)
  const touched = (k: Key, form = f, from = base) => !same(form[k], from[k])
  const dirty = KEYS.some((k) => touched(k))
  const conflicts = KEYS.filter((k) => touched(k) && !same(base[k], current[k]) && !same(f[k], current[k]))

  const persist = (nextF: Form, nextBase: Form) => {
    // A draft exists only while the form differs from what it was started from.
    if (KEYS.some((k) => !same(nextF[k], nextBase[k]))) drafts.write(toFields(nextF, nextBase))
    else drafts.clear()
  }
  const change = (patch: Partial<Form>) => {
    const next = { ...f, ...patch }
    setF(next)
    persist(next, base)
  }
  const discard = () => {
    drafts.clear()
    setRestoredAt(null)
    setF(current)
    setBase(current)
  }
  const cancel = () => {
    drafts.clear()
    setOpen(false)
  }
  /** Conflict choices: keep mine (the base moves to what the series says now) or take the series' value. */
  const keepMine = (k: Key) => {
    const nextBase = { ...base, [k]: current[k] }
    setBase(nextBase)
    persist(f, nextBase)
  }
  const takeTheirs = (k: Key) => {
    const nextF = { ...f, [k]: current[k] }
    const nextBase = { ...base, [k]: current[k] }
    setF(nextF)
    setBase(nextBase)
    persist(nextF, nextBase)
  }

  const save = async () => {
    setChecking(true)
    try {
      // Right before saving: the series as it is now. Only what the person changed goes in; the rest stays as the server has it.
      const fresh = await unwrap(api.GET('/api/series/{id}', { params: { path: { id: s.id } } }))
      const now = fromSeries(fresh)
      const clash = KEYS.filter((k) => touched(k) && !same(base[k], now[k]) && !same(f[k], now[k]))
      if (clash.length > 0) {
        changed(fresh) // the dialog shows the conflict against this
        return
      }
      const out = Object.fromEntries(KEYS.map((k) => [k, touched(k) ? f[k] : now[k]])) as Form
      const d = await update.mutateAsync({
        id: s.id,
        body: { ctSimulationDate: out.ct, contouringDate: out.contouring, startDate: out.start, note: out.note || null, reason: null },
      })
      drafts.clear()
      toast({ title: 'Data série uložena', description: d.recordAndVerifyDate ? `R&V (OVS) ${formatDate(d.recordAndVerifyDate)}` : undefined, tone: 'ok' })
      setOpen(false)
    } catch (e) {
      toast({ title: 'Data se nepodařilo uložit', description: errorText(e), tone: 'warn' })
    } finally {
      setChecking(false)
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next) {
          // Closing with Esc or a click outside keeps the input; it comes back here.
          const d = drafts.read()
          if (d) {
            const r = fromFields(d.fields)
            // Fields the person did not touch follow the series as it is now; touched ones stay theirs.
            const merged = Object.fromEntries(KEYS.map((k) => [k, same(r.f[k], r.base[k]) ? current[k] : r.f[k]])) as Form
            const rebased = Object.fromEntries(KEYS.map((k) => [k, same(r.f[k], r.base[k]) ? current[k] : r.base[k]])) as Form
            setF(merged)
            setBase(rebased)
            setRestoredAt(d.savedAt)
          } else {
            setF(current)
            setBase(current)
            setRestoredAt(null)
          }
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
          {conflicts.length > 0 && (
            <div role="alert" className="flex flex-col gap-2 rounded-md bg-warn-bg px-3 py-2.5 text-small text-warn">
              <p className="m-0 font-medium">Někdo mezitím změnil termíny, které jste upravili. Vyberte, která hodnota platí.</p>
              {conflicts.map((k) => (
                <div key={k} className="flex flex-wrap items-center justify-between gap-2 text-ink">
                  <span>
                    {LABEL[k]}: nyní {show(k, current[k])}, vaše hodnota {show(k, f[k])}
                  </span>
                  <span className="flex gap-1">
                    <Button type="button" variant="secondary" size="sm" onClick={() => takeTheirs(k)}>
                      Ponechat aktuální
                    </Button>
                    <Button type="button" variant="secondary" size="sm" onClick={() => keepMine(k)}>
                      Použít moji
                    </Button>
                  </span>
                </div>
              ))}
            </div>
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
              disabled={!dirty || conflicts.length > 0 || checking}
              onClick={save}
              data-agent-confirm={`Uloží termíny série ${s.code}${f.start && touched('start') ? ` – nové datum zahájení ${formatDate(f.start)}` : ''}.`}
            >
              Uložit data
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
