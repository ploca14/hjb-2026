import { Plus } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import type { Schemas } from '../../app/api'
import { useHasPermission } from '../../app/auth'
import { P } from '../../app/permissions'
import { Button } from '../../components/ui/Button'
import { Field, FieldLabel, TextInput } from '../../components/ui/Field'
import { Select } from '../../components/ui/Select'
import { toast } from '../../components/ui/toast'
import { cn } from '../../lib/cn'
import { errorText } from '../../ui/errors'
import { useAddCourse, useLookups, type SeriesDetail } from '../series/queries'
import { Badge, Missing } from './Badge'
import { Card, CardHeader } from './Card'
import { ContoursLink } from './contours/ContoursLink'
import { sectionId } from './DetailTree'

type Course = Schemas['CourseDto']

const grid = '@2xl:grid-cols-[minmax(0,1fr)_7rem_6rem_9.5rem_9.5rem_6.5rem] @2xl:items-center @2xl:gap-x-4'

/** Courses as DoseRow-style rows: what is prescribed, and whether it is planned and verified. */
export function CoursesSection({ s, onOpenContours }: { s: SeriesDetail; onOpenContours: (courseId: number) => void }) {
  const has = useHasPermission()
  const [adding, setAdding] = useState(false)
  return (
    <Card aria-labelledby="courses-title" className="@container">
      <CardHeader
        id="courses-title"
        title="Kurzy a dávky"
        meta={`${s.courses.filter((c) => c.isActive).length} aktivní`}
        actions={
          has(P.seriesEdit) &&
          !adding && (
            <Button variant="secondary" size="sm" icon={Plus} onClick={() => setAdding(true)}>
              Přidat kurz
            </Button>
          )
        }
      />
      {adding && (
        <div className="px-5 pb-4">
          <AddCourseForm s={s} onDone={() => setAdding(false)} />
        </div>
      )}
      {s.courses.length === 0 ? (
        <p className="m-0 border-t border-line px-5 py-6 text-center text-body text-muted">Série zatím nemá žádný kurz.</p>
      ) : (
        <>
          <div aria-hidden className={cn('hidden border-t border-line px-5 pt-3 pb-1 text-label font-semibold text-muted uppercase @2xl:grid', grid)}>
            <span>Kurz</span>
            <span>Dávka</span>
            <span>Frakce</span>
            <span>Plán</span>
            <span>Ověření</span>
            <span />
          </div>
          <ul className="m-0 list-none border-t border-line p-0 @2xl:border-t-0">
            {s.courses.map((c) => (
              <CourseRow key={c.id} c={c} onOpenContours={() => onOpenContours(c.id)} />
            ))}
          </ul>
        </>
      )}
    </Card>
  )
}

function Cell({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-center gap-2 text-body">
      <span className="text-caption text-muted @2xl:sr-only">{label}</span>
      {children}
    </div>
  )
}

function CourseRow({ c, onOpenContours }: { c: Course; onOpenContours: () => void }) {
  const sub = [c.siteName ?? 'lokalita nezadána', c.techniqueName, c.machineName].filter(Boolean).join(' · ')
  return (
    <li id={sectionId.course(c.id)} className="scroll-mt-6 border-t border-line px-5 py-3 first:border-t-0 @2xl:first:border-t">
      <div className={cn('flex flex-wrap items-center gap-x-6 gap-y-2 @2xl:grid', grid, !c.isActive && 'text-muted')}>
        <div className="min-w-0 basis-full @2xl:basis-auto">
          <div className="flex flex-wrap items-center gap-2 text-body font-semibold">
            Kurz {c.code}
            {c.legacyCode && c.legacyCode !== c.code && <span className="text-caption font-normal text-muted">Access {c.legacyCode}</span>}
            {c.hasOpenDataIssue && <Badge tone="caution">Datová chyba</Badge>}
            {!c.isActive && <Badge tone="none">Neaktivní</Badge>}
          </div>
          <div className="truncate text-caption text-muted">{sub}</div>
        </div>
        <Cell label="Dávka">
          <Missing />
        </Cell>
        <Cell label="Frakce">
          <Missing />
        </Cell>
        <Cell label="Plán">{c.isPlanned ? <Badge tone="ok">Naplánováno</Badge> : <Badge tone="missing">Nenaplánováno</Badge>}</Cell>
        <Cell label="Ověření">
          {!c.requiresVerification ? (
            <Badge tone="none">Nevyžaduje</Badge>
          ) : c.isVerified ? (
            <Badge tone="ok">Ověřeno</Badge>
          ) : (
            <Badge tone="missing">Neověřeno</Badge>
          )}
        </Cell>
        <div className="flex @2xl:justify-end">
          <ContoursLink courseId={c.id} code={c.code} onOpen={onOpenContours} className="ml-0" />
        </div>
      </div>
    </li>
  )
}

function AddCourseForm({ s, onDone }: { s: SeriesDetail; onDone: () => void }) {
  const { data: lookups } = useLookups()
  const add = useAddCourse()
  const [number, setNumber] = useState('')
  const [ids, setIds] = useState<{ siteId: string | null; techniqueId: string | null; machineId: string | null }>({
    siteId: null,
    techniqueId: null,
    machineId: null,
  })
  const num = (v: string | null) => (v ? Number(v) : null)
  const options = (items: { id: number; name: string; isActive: boolean }[] | undefined) =>
    (items ?? []).filter((i) => i.isActive).map((i) => ({ value: String(i.id), label: i.name }))
  const pick = (key: keyof typeof ids, label: string, items: ReturnType<typeof options>) => (
    <Field className="w-48">
      <FieldLabel>{label}</FieldLabel>
      <Select size="md" placeholder="–" options={items} value={ids[key]} onValueChange={(v) => setIds({ ...ids, [key]: v })} />
    </Field>
  )
  const save = () =>
    add
      .mutateAsync({
        id: s.id,
        body: { number: num(number), siteId: num(ids.siteId), techniqueId: num(ids.techniqueId), machineId: num(ids.machineId), note: null },
      })
      .then(
        (d) => {
          toast({ title: 'Kurz přidán', description: d.courses.at(-1)?.code, tone: 'ok' })
          onDone()
        },
        (e) => toast({ title: 'Kurz se nepodařilo přidat', description: errorText(e), tone: 'warn' }),
      )
  return (
    <form onSubmit={(e) => e.preventDefault()} className="flex flex-wrap items-end gap-3 rounded-md border border-line bg-canvas p-4">
      <Field className="w-36">
        <FieldLabel>Číslo kurzu</FieldLabel>
        <div className="flex items-center gap-1.5 text-body text-muted">
          C{s.number}.
          <TextInput inputMode="numeric" placeholder="další" value={number} onValueChange={(v) => setNumber(String(v).replace(/\D/g, ''))} />
        </div>
      </Field>
      {pick('siteId', 'Lokalita', options(lookups?.sites))}
      {pick('techniqueId', 'Technika', options(lookups?.techniques))}
      {pick('machineId', 'Přístroj', options(lookups?.machines))}
      <div className="ml-auto flex gap-2">
        <Button type="button" variant="ghost" onClick={onDone}>
          Zrušit
        </Button>
        <Button type="submit" onClick={save}>
          Uložit kurz
        </Button>
      </div>
    </form>
  )
}
