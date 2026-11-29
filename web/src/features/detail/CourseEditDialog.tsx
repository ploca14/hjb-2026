import { useState, type FormEvent } from 'react'
import type { Schemas } from '../../app/api'
import { Button, buttonClass } from '../../components/ui/Button'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '../../components/ui/Dialog'
import { Field, FieldLabel, TextInput } from '../../components/ui/Field'
import { Select } from '../../components/ui/Select'
import { SwitchRow } from '../../components/ui/SwitchRow'
import { toast } from '../../components/ui/toast'
import { errorText } from '../../ui/errors'
import { useLookups, useUpdateCourse } from '../series/queries'

type Course = Schemas['CourseDto']
type Item = { id: number; name: string; isActive: boolean }

type Form = {
  siteId: string | null
  techniqueId: string | null
  machineId: string | null
  isPlanned: boolean
  isVerified: boolean
  isActive: boolean
  note: string
  reason: string
}

const fromCourse = (c: Course): Form => ({
  siteId: c.siteId !== null ? String(c.siteId) : null,
  techniqueId: c.techniqueId !== null ? String(c.techniqueId) : null,
  machineId: c.machineId !== null ? String(c.machineId) : null,
  isPlanned: c.isPlanned,
  isVerified: c.isVerified,
  isActive: c.isActive,
  note: c.note ?? '',
  reason: '',
})

/** Active values only (AC-WF-13), plus the course's own value if it has since been retired, so the field never shows blank. */
const options = (items: Item[] | undefined, current: number | null) =>
  (items ?? []).filter((i) => i.isActive || i.id === current).map((i) => ({ value: String(i.id), label: i.isActive ? i.name : `${i.name} (vyřazeno)` }))

const num = (v: string | null) => (v ? Number(v) : null)

/**
 * Everything Access lets you set on a course (AC-WF-06): lokalita, technika, přístroj, Naplánováno, Ověřeno, plus
 * Aktivní and the note. Ověřeno is not kept for a technique without QA (AC-WF-12): the switch is off and locked, and
 * picking such a technique turns it off.
 */
export function CourseEditDialog({ c, seriesCode, open, onOpenChange }: { c: Course; seriesCode: string; open: boolean; onOpenChange: (open: boolean) => void }) {
  const { data: lookups } = useLookups()
  const update = useUpdateCourse()
  const [f, setF] = useState<Form>(() => fromCourse(c))
  const [opened, setOpened] = useState(open)
  // Each opening starts from the course as it is now, not from an abandoned edit.
  if (open !== opened) {
    setOpened(open)
    if (open) setF(fromCourse(c))
  }

  const technique = lookups?.techniques.find((t) => t.id === num(f.techniqueId))
  // No technique yet: nothing says QA is not needed, so Ověřeno stays available.
  const needsQa = technique ? technique.requiresVerification : true
  const set = <K extends keyof Form>(key: K) => (value: Form[K]) => setF((prev) => ({ ...prev, [key]: value }))

  const pickTechnique = (value: string | null) => {
    const next = lookups?.techniques.find((t) => t.id === num(value))
    setF((prev) => ({ ...prev, techniqueId: value, isVerified: next && !next.requiresVerification ? false : prev.isVerified }))
  }

  const submit = (e: FormEvent) => {
    e.preventDefault()
    update
      .mutateAsync({
        id: c.id,
        body: {
          siteId: num(f.siteId),
          techniqueId: num(f.techniqueId),
          machineId: num(f.machineId),
          isPlanned: f.isPlanned,
          isVerified: needsQa && f.isVerified,
          isActive: f.isActive,
          note: f.note.trim() || null,
          reason: f.reason.trim() || null,
        },
      })
      .then(
        () => {
          toast({ title: `Kurz ${c.code} uložen`, tone: 'ok' })
          onOpenChange(false)
        },
        (err) => toast({ title: 'Kurz se nepodařilo uložit', description: errorText(err), tone: 'warn' }),
      )
  }

  const pick = (key: 'siteId' | 'machineId', label: string, items: Item[] | undefined, current: number | null) => (
    <Field>
      <FieldLabel>{label}</FieldLabel>
      <Select size="md" placeholder="–" options={options(items, current)} value={f[key]} onValueChange={(v) => set(key)(v)} />
    </Field>
  )

  return (
    <Dialog open={open} onOpenChange={(next) => !update.isPending && onOpenChange(next)}>
      <DialogContent size="md">
        <DialogTitle>Upravit kurz {c.code}</DialogTitle>
        <DialogDescription>Změny se zapíšou do historie série {seriesCode}. Změnu přístroje dostane plánující fyzik jako upozornění.</DialogDescription>
        <form onSubmit={submit} className="mt-5 grid gap-4 sm:grid-cols-2">
          {pick('siteId', 'Lokalita', lookups?.sites, c.siteId)}
          <Field>
            <FieldLabel>Technika</FieldLabel>
            <Select size="md" placeholder="–" options={options(lookups?.techniques, c.techniqueId)} value={f.techniqueId} onValueChange={pickTechnique} />
          </Field>
          {pick('machineId', 'Přístroj', lookups?.machines, c.machineId)}
          <span className="max-sm:hidden" />
          <SwitchRow
            checked={f.isPlanned}
            onCheckedChange={set('isPlanned')}
            label="Naplánováno"
            hint="Příznak kurzu. Krok Plánování se tím neuzavře."
          />
          <SwitchRow
            checked={needsQa && f.isVerified}
            onCheckedChange={set('isVerified')}
            disabled={!needsQa}
            label="Ověřeno"
            hint={needsQa ? 'Dozimetrické QA kurzu je hotové.' : `Technika ${technique?.name ?? ''} ověření nevyžaduje.`}
          />
          <SwitchRow
            checked={f.isActive}
            onCheckedChange={set('isActive')}
            label="Aktivní"
            hint={f.isActive ? 'Kurz se plánuje a počítá do vytížení přístroje.' : 'Neaktivní kurz zůstane v sérii, ale nepočítá se.'}
            className="sm:col-span-2"
          />
          <Field className="sm:col-span-2">
            <FieldLabel>Poznámka</FieldLabel>
            <TextInput value={f.note} onValueChange={(v) => set('note')(String(v))} />
          </Field>
          <Field className="sm:col-span-2">
            <FieldLabel>Důvod změny (nepovinné)</FieldLabel>
            <TextInput placeholder="např. změna techniky po konzultaci" value={f.reason} onValueChange={(v) => set('reason')(String(v))} />
          </Field>
          <DialogFooter className="sm:col-span-2">
            <DialogClose className={buttonClass({ variant: 'secondary' })}>Zrušit</DialogClose>
            <Button type="submit" disabled={update.isPending} data-agent-confirm={`Uloží změny kurzu ${c.code}.`}>
              Uložit kurz
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
