import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate, useSearch } from '@tanstack/react-router'
import { Switch, SwitchThumb } from '@ui-sdk/react/switch'
import { ListTree, Plus, Save } from 'lucide-react'
import { useState, type FormEvent, type ReactNode } from 'react'
import { api, unwrap, type Schemas } from '../../app/api'
import { PageHeader } from '../../components/shell/PageHeader'
import { DataTable, type DataTableColumn } from '../../components/table/DataTable'
import { Button, buttonClass } from '../../components/ui/Button'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '../../components/ui/Dialog'
import { Field, FieldDescription, FieldLabel, NumberField, TextInput } from '../../components/ui/Field'
import { FilterChips } from '../../components/ui/FilterChips'
import { Pill } from '../../components/ui/Pill'
import { SearchField } from '../../components/ui/SearchField'
import { toast } from '../../components/ui/toast'
import { cn } from '../../lib/cn'
import { useUrlText } from '../../lib/useUrlState'
import { EmptyState, ErrorNotice, TableSkeleton } from './pageKit'

type Kind = 'sites' | 'techniques' | 'machines'
type Item = Schemas['LookupAdminItemDto']
type Technique = Schemas['TechniqueAdminDto']
/** Sites and machines; techniques add the planning fields. */
type Row = Item & Partial<Pick<Technique, 'planningDays' | 'requiresVerification'>>

const MAX_PLANNING_DAYS = 30

type KindText = { tab: string; add: string; edit: string; namePlaceholder: string; notePlaceholder: string; externalPlaceholder: string; externalHint: string }
/** Sites and techniques have no external system yet (the MOÚ pack has none), so their External ID is optional and usually empty. */
const OPTIONAL_EXTERNAL = 'ID v jiném systému. Nepovinné, zatím ho nic nepoužívá.'

const kinds: Record<Kind, KindText> = {
  sites: { tab: 'Lokality', add: 'Nová lokalita', edit: 'Upravit lokalitu', namePlaceholder: 'např. prsa', notePlaceholder: 'nepovinné', externalPlaceholder: 'např. BREAST', externalHint: OPTIONAL_EXTERNAL },
  techniques: { tab: 'Techniky', add: 'Nová technika', edit: 'Upravit techniku', namePlaceholder: 'např. VMAT', notePlaceholder: 'např. Volumetric modulated arc therapy', externalPlaceholder: 'např. VMAT', externalHint: OPTIONAL_EXTERNAL },
  machines: {
    tab: 'Přístroje',
    add: 'Nový přístroj',
    edit: 'Upravit přístroj',
    namePlaceholder: 'např. LU6',
    notePlaceholder: 'např. TrueBeam',
    externalPlaceholder: 'např. TrueBeam_LU6',
    externalHint: 'ID přístroje v ARIA (např. TrueBeam_LU1). Podle něj LU dashboard přiřadí termíny z ARIA k přístroji.',
  },
}

const muted = <span className="text-muted">–</span>

const nameColumn: DataTableColumn<Row> = {
  id: 'name',
  header: 'Název',
  sortValue: (r) => r.name.toLocaleLowerCase('cs'),
  text: (r) => r.name,
  cell: (r) => <span className="font-semibold">{r.name}</span>,
}
const noteColumn: DataTableColumn<Row> = {
  id: 'note',
  header: 'Poznámka',
  className: 'w-full',
  sortValue: (r) => r.note,
  text: (r) => r.note ?? '',
  cellTitle: (r) => r.note ?? undefined,
  cell: (r) => (r.note ? <span className="block max-w-[28rem] truncate whitespace-nowrap">{r.note}</span> : muted),
}
/** An empty External ID is the same quiet dash as an empty note: for sites and techniques it is the normal case. */
const externalColumn = (kind: Kind): DataTableColumn<Row> => ({
  id: 'externalId',
  header: 'External ID',
  headerHint: kinds[kind].externalHint,
  sortValue: (r) => r.externalId,
  text: (r) => r.externalId ?? '',
  cell: (r) => (r.externalId ? <span className="font-mono text-caption">{r.externalId}</span> : muted),
})
const planningColumn: DataTableColumn<Row> = {
  id: 'planningDays',
  header: 'Dny plánování',
  headerHint: 'Kolik pracovních dnů po konturaci má fyzik na plánování. Určuje termín kroku Plánování.',
  align: 'end',
  sortValue: (r) => r.planningDays ?? -1,
  text: (r) => (r.planningDays == null ? 'nenastaveno' : String(r.planningDays)),
  cell: (r) => (r.planningDays == null ? muted : <span className="tabular-nums">{r.planningDays}</span>),
}
const verificationColumn: DataTableColumn<Row> = {
  id: 'verification',
  header: 'Ověření (QA)',
  headerHint: 'Zda kurzy s touto technikou procházejí krokem Ověření (dozimetrické QA).',
  sortValue: (r) => (r.requiresVerification ? 0 : 1),
  text: (r) => (r.requiresVerification ? 'ano' : 'ne'),
  cell: (r) => (r.requiresVerification ? 'ano' : <span className="text-muted">ne</span>),
}
const coursesColumn: DataTableColumn<Row> = {
  id: 'courses',
  header: 'Kurzy',
  headerHint: 'Kolik kurzů položku používá. Používanou položku nejde smazat, jen vyřadit; kurzy ji ponechají.',
  align: 'end',
  sortValue: (r) => r.courseCount,
  text: (r) => String(r.courseCount),
  cell: (r) => <span className="tabular-nums">{r.courseCount}</span>,
}
const activeColumn: DataTableColumn<Row> = {
  id: 'active',
  header: 'Stav',
  sortValue: (r) => (r.isActive ? 0 : 1),
  text: (r) => (r.isActive ? 'aktivní' : 'vyřazená'),
  cell: (r) =>
    r.isActive ? (
      <Pill tone="ok">aktivní</Pill>
    ) : (
      <Pill tone="outline" hint="Formuláře ji nenabízejí; kurzy, které ji už mají, ji ponechají.">
        vyřazená
      </Pill>
    ),
}

const columnsFor = (kind: Kind): DataTableColumn<Row>[] =>
  kind === 'techniques'
    ? [nameColumn, noteColumn, externalColumn(kind), planningColumn, verificationColumn, coursesColumn, activeColumn]
    : [nameColumn, noteColumn, externalColumn(kind), coursesColumn, activeColumn]

const queryKey = (kind: Kind) => ['admin-lookups', kind] as const

export function LookupsPage() {
  const kind: Kind = useSearch({ from: '/_app/admin/lookups', select: (s) => s.tab ?? 'sites' })
  const navigate = useNavigate({ from: '/admin/lookups' })
  const setKind = (next: Kind) => void navigate({ search: { tab: next === 'sites' ? undefined : next }, replace: true })

  const sites = useQuery({ queryKey: queryKey('sites'), queryFn: () => unwrap(api.GET('/api/admin/sites')) })
  const techniques = useQuery({ queryKey: queryKey('techniques'), queryFn: () => unwrap(api.GET('/api/admin/techniques')) })
  const machines = useQuery({ queryKey: queryKey('machines'), queryFn: () => unwrap(api.GET('/api/admin/machines')) })
  const current = { sites, techniques, machines }[kind]
  const rows: Row[] = current.data ?? []

  const [editing, setEditing] = useState<Row | 'new' | null>(null)
  const [q, setQ] = useUrlText('q')
  const needle = q.trim().toLocaleLowerCase('cs')
  const list = needle ? rows.filter((r) => `${r.name} ${r.note ?? ''} ${r.externalId ?? ''}`.toLocaleLowerCase('cs').includes(needle)) : rows
  const k = kinds[kind]

  return (
    <>
      <PageHeader
        title="Číselníky"
        subtitle="Lokality, techniky a přístroje pro kurzy. Vyřazené položky formuláře nenabízejí."
        actions={
          <Button icon={Plus} onClick={() => setEditing('new')}>
            {k.add}
          </Button>
        }
      />
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <FilterChips
            label="Číselník"
            value={kind}
            onValueChange={setKind}
            options={[
              { value: 'sites', label: kinds.sites.tab, count: sites.data?.length },
              { value: 'techniques', label: kinds.techniques.tab, count: techniques.data?.length },
              { value: 'machines', label: kinds.machines.tab, count: machines.data?.length },
            ]}
          />
          <SearchField label="Hledat v číselníku" placeholder="Název nebo External ID…" value={q} onValueChange={setQ} className="w-full sm:ml-auto sm:w-72" />
        </div>
        {current.error && <ErrorNotice error={current.error} />}
        {current.isLoading && <TableSkeleton cols={kind === 'techniques' ? 7 : 5} label={`Načítám ${k.tab.toLowerCase()}`} />}
        {current.data && (
          <DataTable
            key={kind}
            label={k.tab}
            columns={columnsFor(kind)}
            rows={list}
            getRowId={(r) => r.id}
            rowLabel={(r) => r.name}
            defaultSort={{ column: 'name', direction: 'asc' }}
            onOpenRow={(r) => setEditing(r)}
            maxHeight="calc(100dvh - 15rem)"
            rowClassName={(r) => (r.isActive ? undefined : 'text-muted [&_td]:text-muted')}
            empty={<EmptyState icon={ListTree} title="Nic jsme nenašli" hint={q ? `Žádná položka neodpovídá „${q}“.` : undefined} />}
          />
        )}
        <p className="m-0 text-caption text-muted">Kliknutím na řádek položku upravíte nebo vyřadíte.</p>
      </div>

      <Dialog open={editing !== null} onOpenChange={(open) => !open && setEditing(null)}>
        <DialogContent size="md">
          {editing && <LookupForm key={`${kind}-${editing === 'new' ? 'new' : editing.id}`} kind={kind} row={editing === 'new' ? null : editing} onDone={() => setEditing(null)} />}
        </DialogContent>
      </Dialog>
    </>
  )
}

type Form = { name: string; note: string; externalId: string; planningDays: number | null; requiresVerification: boolean; isActive: boolean }

function LookupForm({ kind, row, onDone }: { kind: Kind; row: Row | null; onDone: () => void }) {
  const qc = useQueryClient()
  const k = kinds[kind]
  const [f, setF] = useState<Form>({
    name: row?.name ?? '',
    note: row?.note ?? '',
    externalId: row?.externalId ?? '',
    planningDays: row ? (row.planningDays ?? null) : kind === 'techniques' ? 5 : null,
    requiresVerification: row?.requiresVerification ?? false,
    isActive: row?.isActive ?? true,
  })
  const set = <K extends keyof Form>(key: K) => (value: Form[K]) => setF((prev) => ({ ...prev, [key]: value }))

  const save = useMutation({
    mutationFn: async () => {
      const item = { name: f.name, note: f.note || null, externalId: f.externalId || null, isActive: f.isActive }
      if (kind === 'techniques') {
        const body = { ...item, planningDays: f.planningDays, requiresVerification: f.requiresVerification }
        return row
          ? unwrap(api.PUT('/api/admin/techniques/{id}', { params: { path: { id: row.id } }, body }))
          : unwrap(api.POST('/api/admin/techniques', { body }))
      }
      if (kind === 'sites')
        return row ? unwrap(api.PUT('/api/admin/sites/{id}', { params: { path: { id: row.id } }, body: item })) : unwrap(api.POST('/api/admin/sites', { body: item }))
      return row
        ? unwrap(api.PUT('/api/admin/machines/{id}', { params: { path: { id: row.id } }, body: item }))
        : unwrap(api.POST('/api/admin/machines', { body: item }))
    },
    onSuccess: (saved) => {
      const deactivated = row?.isActive && !saved.isActive
      toast({
        title: row ? (deactivated ? `Vyřazeno: ${saved.name}` : `Uloženo: ${saved.name}`) : `Přidáno: ${saved.name}`,
        description: deactivated ? 'Formuláře ji už nenabízejí; kurzy, které ji mají, ji ponechají.' : undefined,
        tone: 'ok',
      })
      qc.invalidateQueries({ queryKey: queryKey(kind) })
      qc.invalidateQueries({ queryKey: ['lookups'] })
      onDone()
    },
  })
  const submit = (e: FormEvent) => {
    e.preventDefault()
    save.mutate()
  }

  return (
    <>
      <DialogTitle>{row ? `${k.edit}: ${row.name}` : k.add}</DialogTitle>
      <DialogDescription>
        {row
          ? row.courseCount > 0
            ? `Položka je u ${courses(row.courseCount)}. Změna se u nich projeví také.`
            : 'Položku zatím nemá žádný kurz.'
          : 'Položka bude hned k výběru u kurzů.'}
      </DialogDescription>
      <form onSubmit={submit} className="mt-5 grid gap-4 sm:grid-cols-2">
        <Field>
          <FieldLabel>Název</FieldLabel>
          <TextInput required maxLength={100} value={f.name} onValueChange={set('name')} placeholder={k.namePlaceholder} />
        </Field>
        <Field>
          <FieldLabel>External ID</FieldLabel>
          <TextInput maxLength={50} value={f.externalId} onValueChange={set('externalId')} placeholder={k.externalPlaceholder} className="font-mono" />
          <FieldDescription>{k.externalHint}</FieldDescription>
        </Field>
        <Field className="sm:col-span-2">
          <FieldLabel>Poznámka</FieldLabel>
          <TextInput value={f.note} onValueChange={set('note')} placeholder={k.notePlaceholder} />
        </Field>
        {kind === 'techniques' && (
          <>
            <Field>
              <FieldLabel>Dny plánování</FieldLabel>
              <NumberField label="den plánování" min={0} max={MAX_PLANNING_DAYS} value={f.planningDays} onValueChange={(v) => set('planningDays')(v)} />
              <FieldDescription>Pracovní dny po konturaci, 0–{MAX_PLANNING_DAYS}. Platí od dalšího přepočtu termínů.</FieldDescription>
            </Field>
            <SwitchRow
              checked={f.requiresVerification}
              onCheckedChange={set('requiresVerification')}
              label="Vyžaduje ověření (QA)"
              hint="Kurzy s touto technikou projdou krokem Ověření."
              besideField
            />
          </>
        )}
        {row && (
          <SwitchRow
            checked={f.isActive}
            onCheckedChange={set('isActive')}
            label="Aktivní"
            hint={f.isActive ? 'Formuláře ji nabízejí u nových kurzů.' : 'Vyřazená: formuláře ji nenabízejí, kurzy ji ponechají.'}
            className="sm:col-span-2"
          />
        )}
        {save.error && <ErrorNotice error={save.error} className="sm:col-span-2" />}
        <DialogFooter className="sm:col-span-2">
          <DialogClose className={buttonClass({ variant: 'secondary' })}>Zrušit</DialogClose>
          <Button
            type="submit"
            icon={row ? Save : Plus}
            disabled={save.isPending}
            data-agent-confirm={row ? `Uloží změny položky „${row.name}“ v číselníku.` : 'Přidá novou položku do číselníku.'}
          >
            {row ? 'Uložit' : 'Přidat'}
          </Button>
        </DialogFooter>
      </form>
    </>
  )
}

/** „u 1 kurzu“, „u 3 kurzů“ (genitive). */
const courses = (n: number) => (n === 1 ? '1 kurzu' : `${n} kurzů`)

function SwitchRow({
  checked,
  onCheckedChange,
  label,
  hint,
  besideField,
  className,
}: {
  checked: boolean
  onCheckedChange: (value: boolean) => void
  label: string
  hint: ReactNode
  /** Next to a labelled field: drops to the field's input row. */
  besideField?: boolean
  className?: string
}) {
  return (
    <label className={cn('flex cursor-pointer items-start gap-3 self-start text-body', besideField && 'sm:pt-[26px]', className)}>
      <Switch
        checked={checked}
        onCheckedChange={onCheckedChange}
        className="relative inline-flex h-6 w-10 shrink-0 cursor-pointer items-center rounded-full bg-line-strong p-0.5 transition-colors duration-150 ease-out outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-ink data-checked:bg-ink motion-reduce:transition-none"
      >
        <SwitchThumb className="block size-5 rounded-full bg-surface shadow-card transition-[translate] duration-150 ease-out data-checked:translate-x-4 motion-reduce:transition-none" />
      </Switch>
      <span className="flex flex-col gap-0.5">
        <span className="font-medium text-ink">{label}</span>
        <span className="text-caption text-muted">{hint}</span>
      </span>
    </label>
  )
}
