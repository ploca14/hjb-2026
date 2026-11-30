import { Toggle, ToggleGroup } from '@ui-sdk/react/toggle'
import { MapPinOff, Pencil, Plus } from 'lucide-react'
import { useState } from 'react'
import type { Schemas } from '../../app/api'
import { useHasPermission } from '../../app/auth'
import { P } from '../../app/permissions'
import { BodyMap, siteRegions, type BodyRegion } from '../../components/clinical/BodyMap'
import { Button, IconButton } from '../../components/ui/Button'
import { Field, FieldLabel, TextInput } from '../../components/ui/Field'
import { Select } from '../../components/ui/Select'
import { toast } from '../../components/ui/toast'
import { cn } from '../../lib/cn'
import { errorText } from '../../ui/errors'
import { machineOptions, suggestionNote, useMachineSuggestion } from '../dashboard/forecast'
import { useAddCourse, useLookups, type SeriesDetail } from '../series/queries'
import { Badge } from './Badge'
import { CourseEditDialog } from './CourseEditDialog'
import { MachinePicker } from './MachinePicker'
import { TechniquePicker } from './TechniquePicker'

type Course = Schemas['CourseDto']

/** The data has no breast side, so a breast course is drawn on the left and the map says so. */
const ASSUMED_BREAST_SIDE: BodyRegion = 'prs-l'

/** Where a course is on the body map. */
export function courseRegion(c: Course): BodyRegion | null {
  const regions = c.siteName ? siteRegions(c.siteName) : []
  return regions.includes(ASSUMED_BREAST_SIDE) ? ASSUMED_BREAST_SIDE : (regions[0] ?? null)
}

const row = cn(
  'grid grid-cols-1 items-center gap-x-4 gap-y-2 border-t border-line px-6 py-3 first:border-t-0',
  // One line only where the course name keeps its room; narrower, the picker and badges wrap below it.
  '@3xl:grid-cols-[minmax(0,1fr)_7.5rem_9.5rem_8.5rem_auto]',
  'transition-colors duration-150 ease-out motion-reduce:transition-none has-[[data-pressed]]:bg-brand-bg/60',
)

/**
 * The Kurzy tab: courses as compact rows beside a small body map; the chosen course (row, map or the patient tree) is
 * highlighted on both. No dose columns: the API has no dose or fractions yet, and a column of „Nezadáno“
 * says nothing.
 */
export function CoursesSection({ s, selected, onSelect }: { s: SeriesDetail; selected: number | null; onSelect: (courseId: number) => void }) {
  const has = useHasPermission()
  const [adding, setAdding] = useState(false)
  const current = s.courses.find((c) => c.id === selected) ?? null
  const currentRegion = current ? courseRegion(current) : null
  const mapped = s.courses.flatMap((c) => {
    const region = courseRegion(c)
    return region ? [{ course: c, region }] : []
  })

  const pickRegion = (region: BodyRegion | undefined) => {
    const r = region ?? currentRegion
    if (!r) return
    const here = mapped.filter((m) => m.region === r).map((m) => m.course)
    const next = here[(here.findIndex((c) => c.id === selected) + 1) % here.length]
    if (next) onSelect(next.id)
  }

  return (
    <div className="@container">
      <div className="flex min-h-14 flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-line px-6 py-3">
        <p className="m-0 text-body text-muted tabular-nums">
          {s.courses.length === 1 ? '1 kurz' : `${s.courses.length} ${s.courses.length < 5 && s.courses.length > 0 ? 'kurzy' : 'kurzů'}`}
          {s.courses.some((c) => !c.isActive) && `, ${s.courses.filter((c) => c.isActive).length} aktivní`}
        </p>
        {has(P.seriesEdit) && !adding && (
          <Button key="add-course" type="button" variant="secondary" size="sm" icon={Plus} onClick={() => setAdding(true)}>
            Přidat kurz
          </Button>
        )}
      </div>
      {adding && (
        <div className="border-b border-line p-6">
          <AddCourseForm s={s} onDone={() => setAdding(false)} />
        </div>
      )}
      <div className="grid @xl:grid-cols-[minmax(0,1fr)_12rem]">
        {s.courses.length === 0 ? (
          <p className="m-0 self-center px-6 py-6 text-center text-body text-muted">Série zatím nemá žádný kurz.</p>
        ) : (
          <ToggleGroup<string>
            aria-label="Kurzy série"
            orientation="vertical"
            value={selected !== null ? [String(selected)] : []}
            onValueChange={(next) => next[0] && onSelect(Number(next[0]))}
            className="@container flex min-w-0 flex-col self-start"
          >
            {s.courses.map((c) => (
              <CourseRow key={c.id} c={c} s={s} mapped={courseRegion(c) !== null} onSelect={() => onSelect(c.id)} />
            ))}
          </ToggleGroup>
        )}
        <div className="flex flex-col items-center justify-center border-line px-4 py-4 @max-xl:border-t @xl:border-l">
          <BodyMap
            label="Lokalita kurzů na mapě těla"
            value={currentRegion ? [currentRegion] : []}
            onChange={(next) => pickRegion(next[0])}
            available={[...new Set(mapped.map((m) => m.region))]}
            markers={[...new Map(mapped.map((m) => [m.region, { region: m.region, active: m.region === currentRegion }])).values()]}
            className="w-full [&_svg]:max-w-[78px]"
          />
          {currentRegion === ASSUMED_BREAST_SIDE && (
            <p className="m-0 mt-1 text-center text-caption text-muted">strana v datech není</p>
          )}
        </div>
      </div>
    </div>
  )
}

function CourseRow({ c, s, mapped, onSelect }: { c: Course; s: SeriesDetail; mapped: boolean; onSelect: () => void }) {
  const has = useHasPermission()
  const canMove = has(P.seriesEdit)
  // With the picker in its own column the caption keeps only the technique; read-only users see the machine there.
  const gear = [c.techniqueName, canMove ? null : c.machineName].filter(Boolean).join(' · ')
  const gearEmpty = canMove ? 'technika nezadána' : 'technika a přístroj nezadány'
  const [editing, setEditing] = useState(false)
  return (
    <div id={`course-${c.id}`} className={cn(row, !c.isActive && 'text-muted')} onClick={onSelect}>
      <Toggle
        value={String(c.id)}
        aria-label={`Kurz ${c.code}, ${c.siteName ?? 'lokalita nezadána'}`}
        className="-mx-2 -my-1 flex min-w-0 cursor-pointer flex-col items-start gap-0.5 rounded-md border-0 bg-transparent px-2 py-1 text-left outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-ink"
      >
        <span className="flex flex-wrap items-center gap-2 text-body font-semibold text-ink">
          {c.code}
          {c.legacyCode && c.legacyCode !== c.code && <span className="text-caption font-normal text-muted">Access {c.legacyCode}</span>}
          {c.hasOpenDataIssue && <Badge tone="caution">Datová chyba</Badge>}
          {!c.isActive && <Badge tone="none">Neaktivní</Badge>}
        </span>
        <span className="flex min-w-0 flex-wrap items-center gap-x-1.5 text-caption text-muted">
          <span className="text-ink-2">{c.siteName ?? 'lokalita nezadána'}</span>
          {!mapped && (
            <span className="inline-flex items-center gap-1">
              <MapPinOff aria-hidden size={12} />
              mimo mapu
            </span>
          )}
          <span aria-hidden>·</span>
          <span>{gear || gearEmpty}</span>
        </span>
      </Toggle>
      <div className="col-span-full flex flex-wrap items-center gap-2 @3xl:contents">
        {canMove ? <MachinePicker c={c} s={s} /> : <span className="max-@3xl:hidden" />}
        <span>{c.isPlanned ? <Badge tone="ok">Naplánováno</Badge> : <Badge tone="missing">Nenaplánováno</Badge>}</span>
        <span>
          {c.techniqueId == null ? (
            <Badge tone="caution">QA neurčeno</Badge>
          ) : !c.requiresVerification ? (
            <Badge tone="none">QA nevyžaduje</Badge>
          ) : c.isVerified ? (
            <Badge tone="ok">Ověřeno</Badge>
          ) : (
            <Badge tone="missing">Neověřeno</Badge>
          )}
        </span>
        {canMove && (
          // The row selects its course on click; editing is its own control.
          <span onClick={(e) => e.stopPropagation()} className="contents">
            <IconButton aria-label={`Upravit kurz ${c.code}`} icon={Pencil} size="sm" onClick={() => setEditing(true)} />
            <CourseEditDialog c={c} seriesId={s.id} seriesCode={s.code} open={editing} onOpenChange={setEditing} />
          </span>
        )}
      </div>
      {c.isActive && c.techniqueId == null && (
        <div className="col-span-full flex flex-wrap items-center gap-x-3 gap-y-2 text-small text-ink-2">
          <span>QA zatím neurčeno: chybí technika</span>
          {canMove && <TechniquePicker c={c} seriesId={s.id} seriesCode={s.code} />}
        </div>
      )}
    </div>
  )
}

/** What the form needs of a series; the detail and a list row (Přehled sérií, „Rozbalit kurzy“) both have it. */
export type CourseTarget = Pick<SeriesDetail, 'id' | 'number' | 'code' | 'startDate' | 'ctSimulationDate'>

export function AddCourseForm({ s, onDone }: { s: CourseTarget; onDone: () => void }) {
  const { data: lookups } = useLookups()
  const add = useAddCourse()
  const [number, setNumber] = useState('')
  const [ids, setIds] = useState<{ siteId: string | null; techniqueId: string | null; machineId: string | null }>({
    siteId: null,
    techniqueId: null,
    machineId: null,
  })
  const machineLoad = useMachineSuggestion({ startDate: s.startDate, ctSimulationDate: s.ctSimulationDate, techniqueId: ids.techniqueId })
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
      {pick('machineId', 'Přístroj', machineOptions(lookups?.machines, machineLoad.data))}
      {machineLoad.data && <p className="m-0 basis-full text-small text-muted">{suggestionNote(machineLoad.data, ids.machineId)}</p>}
      <div className="ml-auto flex gap-2">
        <Button type="button" variant="ghost" onClick={onDone}>
          Zrušit
        </Button>
        <Button type="submit" onClick={save} data-agent-confirm={`Přidá k sérii ${s.code} nový kurz.`}>
          Uložit kurz
        </Button>
      </div>
    </form>
  )
}
