import { useQueryClient } from '@tanstack/react-query'
import { ClipboardPaste } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { api, unwrap } from '../../app/api'
import { useHasPermission } from '../../app/auth'
import { P } from '../../app/permissions'
import { Button, buttonClass } from '../../components/ui/Button'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '../../components/ui/Dialog'
import { Field, FieldDescription, FieldLabel, TextArea } from '../../components/ui/Field'
import { SwitchRow } from '../../components/ui/SwitchRow'
import { toast } from '../../components/ui/toast'
import { cn } from '../../lib/cn'
import { errorText } from '../../ui/errors'
import { birthNumberDigits, formatBirthNumber } from './birthNumber'

/** Access's message for a paste whose rows don't all have three columns (AC-WF-16). */
const BAD_FORMAT = 'Data ve schránce nemají správný formát!'

type Row = { line: number; birthNumber: string; lastName: string; firstName: string; problem: string | null }
type Parsed = { ok: true; rows: Row[] } | { ok: false; message: string }
type Outcome = { tone: 'ok' | 'warn'; text: string }

/**
 * Rows „rodné číslo ⇥ příjmení ⇥ jméno“ as Excel or Access copy them. Like Access, one row with another number of
 * columns refuses the whole paste. The slash (and spaces) leave the birth number; a number the server would refuse
 * (not 9–10 digits), a missing name or a number repeated in the paste marks only its row.
 */
function parsePatients(text: string): Parsed {
  const lines = text
    .split(/\r?\n/)
    .map((l, i) => ({ text: l, line: i + 1 }))
    .filter((l) => l.text.trim() !== '')
  if (lines.length === 0) return { ok: true, rows: [] }
  if (lines.some((l) => l.text.split('\t').length !== 3)) return { ok: false, message: BAD_FORMAT }

  const seen = new Set<string>()
  const rows = lines.map(({ text: t, line }) => {
    const [rawNumber, last, first] = t.split('\t').map((c) => c.trim())
    const birthNumber = birthNumberDigits(rawNumber)
    let problem: string | null = null
    if (!/^\d{9,10}$/.test(birthNumber)) problem = 'Rodné číslo musí mít 9–10 číslic.'
    else if (!last || !first) problem = 'Chybí příjmení nebo jméno.'
    else if (seen.has(birthNumber)) problem = 'Rodné číslo je ve vložených datech dvakrát.'
    seen.add(birthNumber)
    return { line, birthNumber, lastName: last, firstName: first, problem }
  })
  return { ok: true, rows }
}

/** Accusative after a verb: „založí 1 pacienta“, „3 pacienty“, „5 pacientů“. */
const pacienti = (n: number) => (n === 1 ? '1 pacienta' : n >= 2 && n <= 4 ? `${n} pacienty` : `${n} pacientů`)

/** „Vložit pacienty“ next to Nová série: several patients at once from the clipboard (Access „Vložit ze schránky“). */
export function PastePatientsButton() {
  const has = useHasPermission()
  const [open, setOpen] = useState(false)
  if (!has(P.seriesEdit)) return null
  return (
    <>
      <Button variant="secondary" icon={ClipboardPaste} aria-haspopup="dialog" onClick={() => setOpen(true)}>
        Vložit pacienty
      </Button>
      <PastePatientsDialog open={open} onOpenChange={setOpen} />
    </>
  )
}

function PastePatientsDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const qc = useQueryClient()
  const [text, setText] = useState('')
  const [withSeries, setWithSeries] = useState(true)
  const [saving, setSaving] = useState(false)
  const [outcomes, setOutcomes] = useState<Record<number, Outcome>>({})
  const [clipboardNote, setClipboardNote] = useState<string | null>(null)

  const parsed = parsePatients(text)
  const rows = parsed.ok ? parsed.rows : []
  const todo = rows.filter((r) => !r.problem && outcomes[r.line]?.tone !== 'ok')
  const done = Object.keys(outcomes).length > 0

  const reset = () => {
    setText('')
    setOutcomes({})
    setClipboardNote(null)
  }
  const change = (next: boolean) => {
    if (saving) return
    if (!next) reset()
    onOpenChange(next)
  }

  const readClipboard = async () => {
    try {
      setText(await navigator.clipboard.readText())
      setOutcomes({})
      setClipboardNote(null)
    } catch {
      setClipboardNote('Prohlížeč nepovolil čtení schránky. Vložte data do pole zkratkou Ctrl+V.')
    }
  }

  // One by one, in the pasted order. A failed row (the birth number exists) doesn't stop the rest.
  const save = async (e: FormEvent) => {
    e.preventDefault()
    if (todo.length === 0) return
    setSaving(true)
    const results: Record<number, Outcome> = { ...outcomes }
    for (const r of todo) {
      let patientId: number
      try {
        const patient = await unwrap(api.POST('/api/patients', { body: { birthNumber: r.birthNumber, lastName: r.lastName, firstName: r.firstName } }))
        patientId = patient.id
      } catch (err) {
        results[r.line] = { tone: 'warn', text: errorText(err) }
        continue
      }
      if (!withSeries) {
        results[r.line] = { tone: 'ok', text: 'Pacient založen' }
        continue
      }
      try {
        const series = await unwrap(
          api.POST('/api/patients/{id}/series', {
            params: { path: { id: patientId } },
            body: { number: null, ctSimulationDate: null, contouringDate: null, startDate: null, note: null },
          }),
        )
        results[r.line] = { tone: 'ok', text: `Založen se sérií ${series.code}` }
      } catch (err) {
        results[r.line] = { tone: 'warn', text: `Pacient založen, série ne: ${errorText(err)}` }
      }
    }
    setOutcomes(results)
    setSaving(false)
    void qc.invalidateQueries({ queryKey: ['patients'] })
    void qc.invalidateQueries({ queryKey: ['series'] })

    const created = todo.filter((r) => results[r.line]?.tone === 'ok').length
    const failed = todo.length - created
    toast({
      title: created > 0 ? `Založení pacienti: ${created}` : 'Nikoho se nepodařilo založit',
      description: failed > 0 ? `Nezaložení: ${failed}, důvod je u řádku.` : undefined,
      tone: failed > 0 ? 'warn' : 'ok',
    })
  }

  return (
    <Dialog open={open} onOpenChange={change}>
      <DialogContent size="lg">
        <DialogTitle>Vložit pacienty ze schránky</DialogTitle>
        <DialogDescription>
          Každý řádek je jeden pacient: rodné číslo, příjmení a jméno oddělené tabulátorem, jak je zkopíruje Excel. Lomítko v rodném čísle se
          odstraní.
        </DialogDescription>
        <form onSubmit={save} className="mt-5 flex flex-col gap-4">
          <Field>
            <div className="flex items-end justify-between gap-3">
              <FieldLabel>Data</FieldLabel>
              <Button type="button" variant="ghost" size="sm" icon={ClipboardPaste} onClick={() => void readClipboard()}>
                Vložit ze schránky
              </Button>
            </div>
            <TextArea
              autoFocus
              rows={5}
              spellCheck={false}
              placeholder={'861115/6312\tNovák\tJan\n9055123336\tNováková\tEva'}
              value={text}
              onValueChange={(v) => {
                setText(String(v))
                setOutcomes({})
              }}
              className="max-h-60 font-mono text-small"
            />
            {clipboardNote && <FieldDescription>{clipboardNote}</FieldDescription>}
          </Field>

          {!parsed.ok && (
            <p role="alert" className="m-0 rounded-md bg-warn-bg px-3 py-2 text-body font-medium text-warn">
              {parsed.message}
            </p>
          )}

          {rows.length > 0 && (
            <div className="max-h-64 overflow-y-auto rounded-md border border-line">
              <table className="w-full border-collapse text-body">
                <thead className="sticky top-0 bg-subtle text-left text-caption text-muted">
                  <tr>
                    <th className="px-3 py-1.5 font-medium">Rodné číslo</th>
                    <th className="px-3 py-1.5 font-medium">Příjmení</th>
                    <th className="px-3 py-1.5 font-medium">Jméno</th>
                    <th className="px-3 py-1.5 font-medium">Stav</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => {
                    const outcome = outcomes[r.line]
                    const note = r.problem ?? outcome?.text ?? 'K založení'
                    const tone = r.problem ? 'warn' : (outcome?.tone ?? null)
                    return (
                      <tr key={r.line} className="border-t border-line">
                        <td className="px-3 py-1.5 font-mono tabular-nums">{formatBirthNumber(r.birthNumber)}</td>
                        <td className="px-3 py-1.5">{r.lastName}</td>
                        <td className="px-3 py-1.5">{r.firstName}</td>
                        <td className={cn('px-3 py-1.5 text-small', tone === 'warn' ? 'text-warn' : tone === 'ok' ? 'text-ok' : 'text-muted')}>{note}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}

          <SwitchRow
            checked={withSeries}
            onCheckedChange={setWithSeries}
            disabled={saving}
            label="Založit každému sérii"
            hint="Pacient se hned objeví v Přehledu sérií, termíny se doplní později. Bez série ho najdete jen při zakládání nové série."
          />

          <DialogFooter>
            <DialogClose className={buttonClass({ variant: 'secondary' })}>{done ? 'Zavřít' : 'Zrušit'}</DialogClose>
            <Button
              type="submit"
              icon={ClipboardPaste}
              disabled={saving || todo.length === 0}
              data-agent-confirm={`Založí ${pacienti(todo.length)} z vložených dat${withSeries ? ' a každému sérii' : ''}.`}
            >
              {todo.length > 0 ? `Založit ${pacienti(todo.length)}` : 'Založit'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
