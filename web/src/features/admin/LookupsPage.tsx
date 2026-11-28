import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate, useSearch } from '@tanstack/react-router'
import { Switch, SwitchThumb } from '@ui-sdk/react/switch'
import { ListTree, Plus, Save, Users } from 'lucide-react'
import { useState, type FormEvent, type ReactNode } from 'react'
import { api, unwrap, type Schemas } from '../../app/api'
import { useHasPermission } from '../../app/auth'
import { P } from '../../app/permissions'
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
import { UserForm, type FixedRole } from './UsersPage'

type LookupKind = 'sites' | 'techniques' | 'machines'
/** Lékaři and Fyzici are people (users with that role), edited with the Uživatelé form. */
type PeopleKind = 'physicians' | 'physicists'
type Kind = LookupKind | PeopleKind
type Person = Schemas['UserDto']
type Item = Schemas['LookupAdminItemDto']
type Technique = Schemas['TechniqueAdminDto']
/** Sites and machines; techniques add the planning fields. */
type Row = Item & Partial<Pick<Technique, 'planningDays' | 'requiresVerification'>>

const MAX_PLANNING_DAYS = 30

type KindText = { tab: string; add: string; edit: string; namePlaceholder: string; notePlaceholder: string; externalPlaceholder: string; externalHint: string }
/** Sites and techniques have no external system yet (the MOÚ pack has none), so their External ID is optional and usually empty. */
const OPTIONAL_EXTERNAL = 'ID v jiném systému. Nepovinné, zatím ho nic nepoužívá.'

const kinds: Record<LookupKind, KindText> = {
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
const externalColumn = (kind: LookupKind): DataTableColumn<Row> => ({
  id: 'externalId',
  header: 'External ID',
  headerHint: kinds[kind].externalHint,
  sortValue: (r) => r.externalId,
  text: (r) => r.externalId ?? '',
  cell: (r) => (r.externalId ? <span className="font-mono text-caption">{r.externalId}</span> : muted),
})
const planningColumn: DataTableColumn<Row> = {
  id: 'planningDays',
  header: 'Počet dnů pro plánování',
  headerHint: 'Kolik pracovních dnů po konturaci má fyzik na plánování. Určuje termín kroku Plánování.',
  align: 'end',
  sortValue: (r) => r.planningDays ?? -1,
  text: (r) => (r.planningDays == null ? 'nenastaveno' : String(r.planningDays)),
  cell: (r) => (r.planningDays == null ? muted : <span className="tabular-nums">{r.planningDays}</span>),
}
const verificationColumn: DataTableColumn<Row> = {
  id: 'verification',
  header: 'Ověření',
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
  header: 'Aktivní',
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

const columnsFor = (kind: LookupKind): DataTableColumn<Row>[] =>
  kind === 'techniques'
    ? [nameColumn, noteColumn, externalColumn(kind), planningColumn, verificationColumn, coursesColumn, activeColumn]
    : [nameColumn, noteColumn, externalColumn(kind), coursesColumn, activeColumn]

const queryKey = (kind: LookupKind) => ['admin-lookups', kind] as const

/** Role code (Role.Name) behind each people tab, and how the tab speaks about one person. */
const people: Record<PeopleKind, { role: string; tab: string; add: string }> = {
  physicians: { role: 'Physician', tab: 'Lékaři', add: 'Nový lékař' },
  physicists: { role: 'MedicalPhysicist', tab: 'Fyzici', add: 'Nový fyzik' },
}
const isPeople = (kind: Kind): kind is PeopleKind => kind in people

const personColumns: DataTableColumn<Person>[] = [
  {
    id: 'lastName',
    header: 'Příjmení',
    sortValue: (u) => `${u.lastName} ${u.firstName}`.toLocaleLowerCase('cs'),
    text: (u) => u.lastName,
    cell: (u) => <span className="font-semibold">{u.lastName}</span>,
  },
  { id: 'firstName', header: 'Jméno', sortValue: (u) => u.firstName, cell: (u) => u.firstName },
  {
    id: 'aria',
    header: 'ARIA ID',
    headerHint: 'Identifikátor v ARIA; posílá se při přiřazení kroku.',
    sortValue: (u) => u.externalId,
    text: (u) => u.externalId ?? '',
    cell: (u) => (u.externalId ? <span className="font-mono text-caption">{u.externalId}</span> : muted),
  },
  {
    id: 'login',
    header: 'Přihlášení',
    className: 'w-full',
    sortValue: (u) => u.userName,
    text: (u) => u.userName ?? 'bez přihlášení',
    cell: (u) => u.userName ?? <span className="text-muted">bez přihlášení</span>,
  },
  {
    id: 'active',
    header: 'Aktivní',
    sortValue: (u) => (u.isActive ? 0 : 1),
    text: (u) => (u.isActive ? 'aktivní' : 'vyřazený'),
    cell: (u) =>
      u.isActive ? (
        <Pill tone="ok">aktivní</Pill>
      ) : (
        <Pill tone="outline" hint="Nejde přiřadit ke krokům; série, které už vedl, ho ponechají.">
          vyřazený
        </Pill>
      ),
  },
]

export function LookupsPage() {
  const kind: Kind = useSearch({ from: '/_app/admin/lookups', select: (s) => s.tab ?? 'sites' })
  const navigate = useNavigate({ from: '/admin/lookups' })
  const setKind = (next: Kind) => void navigate({ search: { tab: next === 'sites' ? undefined : next }, replace: true })
  const can = useHasPermission()
  // Lékaři and Fyzici are users: they need the Uživatelé permission too (the admin has both).
  const canPeople = can(P.usersManage)

  const sites = useQuery({ queryKey: queryKey('sites'), queryFn: () => unwrap(api.GET('/api/admin/sites')) })
  const techniques = useQuery({ queryKey: queryKey('techniques'), queryFn: () => unwrap(api.GET('/api/admin/techniques')) })
  const machines = useQuery({ queryKey: queryKey('machines'), queryFn: () => unwrap(api.GET('/api/admin/machines')) })
  // Same key as Uživatelé, so a change on either page shows on both.
  const users = useQuery({ queryKey: ['users'], queryFn: () => unwrap(api.GET('/api/users')), enabled: canPeople })
  const roles = useQuery({ queryKey: ['roles'], queryFn: () => unwrap(api.GET('/api/roles')), enabled: canPeople && can(P.rolesManage) })
  const ofRole = (role: string) => (users.data ?? []).filter((u) => u.roleName === role)

  const [editing, setEditing] = useState<Row | 'new' | null>(null)
  const [editingPerson, setEditingPerson] = useState<Person | 'new' | null>(null)
  const [q, setQ] = useUrlText('q')
  const needle = q.trim().toLocaleLowerCase('cs')

  const peopleKind = isPeople(kind) && canPeople ? kind : null
  const lookupKind: LookupKind = isPeople(kind) ? 'sites' : kind
  const lookup = { sites, techniques, machines }[lookupKind]
  const current = peopleKind ? users : lookup
  const rows: Row[] = lookup.data ?? []
  const list = needle ? rows.filter((r) => `${r.name} ${r.note ?? ''} ${r.externalId ?? ''}`.toLocaleLowerCase('cs').includes(needle)) : rows
  const pk = peopleKind ? people[peopleKind] : null
  const persons = pk ? ofRole(pk.role) : []
  const personList = needle ? persons.filter((u) => `${u.lastName} ${u.firstName} ${u.externalId ?? ''}`.toLocaleLowerCase('cs').includes(needle)) : persons
  const k = kinds[lookupKind]
  // A new person gets the tab's role: its id from someone who has it, else from the role list.
  const roleId = pk ? (persons[0]?.roleId ?? roles.data?.find((r) => r.name === pk.role)?.id) : undefined
  const fixedRole: FixedRole | undefined = pk && roleId != null ? { id: roleId, add: pk.add } : undefined

  return (
    <>
      <PageHeader
        title="Číselníky"
        subtitle={
          canPeople
            ? 'Lokality, techniky, přístroje, lékaři a fyzici. Vyřazené položky formuláře nenabízejí.'
            : 'Lokality, techniky a přístroje pro kurzy. Vyřazené položky formuláře nenabízejí.'
        }
        actions={
          pk ? (
            <Button icon={Plus} disabled={!fixedRole} onClick={() => setEditingPerson('new')}>
              {pk.add}
            </Button>
          ) : (
            <Button icon={Plus} onClick={() => setEditing('new')}>
              {k.add}
            </Button>
          )
        }
      />
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <FilterChips<Kind>
            label="Číselník"
            value={peopleKind ?? lookupKind}
            onValueChange={setKind}
            options={[
              { value: 'sites', label: kinds.sites.tab, count: sites.data?.length },
              { value: 'techniques', label: kinds.techniques.tab, count: techniques.data?.length },
              { value: 'machines', label: kinds.machines.tab, count: machines.data?.length, hint: 'Urychlovače (LU1–LU5 a další), na kterých se ozařuje.' },
              ...(canPeople
                ? [
                    { value: 'physicians' as const, label: people.physicians.tab, count: users.data && ofRole(people.physicians.role).length },
                    { value: 'physicists' as const, label: people.physicists.tab, count: users.data && ofRole(people.physicists.role).length },
                  ]
                : []),
            ]}
          />
          <SearchField
            label="Hledat v číselníku"
            placeholder={pk ? 'Příjmení, jméno nebo ARIA ID…' : 'Název nebo External ID…'}
            value={q}
            onValueChange={setQ}
            className="w-full sm:ml-auto sm:w-72"
          />
        </div>
        {current.error && <ErrorNotice error={current.error} />}
        {current.isLoading && (
          <TableSkeleton cols={pk ? 5 : lookupKind === 'techniques' ? 7 : 5} label={`Načítám ${(pk?.tab ?? k.tab).toLowerCase()}`} />
        )}
        {pk && users.data && (
          <DataTable
            key={peopleKind}
            label={pk.tab}
            columns={personColumns}
            rows={personList}
            getRowId={(u) => u.id}
            rowLabel={(u) => u.displayName}
            defaultSort={{ column: 'lastName', direction: 'asc' }}
            onOpenRow={(u) => setEditingPerson(u)}
            maxHeight="calc(100dvh - 15rem)"
            rowClassName={(u) => (u.isActive ? undefined : 'text-muted [&_td]:text-muted')}
            empty={<EmptyState icon={Users} title="Nikoho jsme nenašli" hint={q ? `Nikdo neodpovídá „${q}“.` : undefined} />}
          />
        )}
        {!pk && lookup.data && (
          <DataTable
            key={lookupKind}
            label={k.tab}
            columns={columnsFor(lookupKind)}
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
        <p className="m-0 text-caption text-muted">
          {pk ? 'Kliknutím na řádek údaje upravíte; vyřadíte přepínačem Aktivní.' : 'Kliknutím na řádek položku upravíte nebo vyřadíte.'}
        </p>
      </div>

      <Dialog open={editing !== null} onOpenChange={(open) => !open && setEditing(null)}>
        <DialogContent size="md">
          {editing && (
            <LookupForm
              key={`${lookupKind}-${editing === 'new' ? 'new' : editing.id}`}
              kind={lookupKind}
              row={editing === 'new' ? null : editing}
              onDone={() => setEditing(null)}
            />
          )}
        </DialogContent>
      </Dialog>
      <Dialog open={editingPerson !== null} onOpenChange={(open) => !open && setEditingPerson(null)}>
        <DialogContent size="lg">
          {editingPerson && pk && (
            <UserForm
              key={`${peopleKind}-${editingPerson === 'new' ? 'new' : editingPerson.id}`}
              user={editingPerson === 'new' ? null : editingPerson}
              roles={roles.data ?? []}
              fixedRole={fixedRole}
              onDone={() => setEditingPerson(null)}
            />
          )}
        </DialogContent>
      </Dialog>
    </>
  )
}

type Form = { name: string; note: string; externalId: string; planningDays: number | null; requiresVerification: boolean; isActive: boolean }

function LookupForm({ kind, row, onDone }: { kind: LookupKind; row: Row | null; onDone: () => void }) {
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
              <FieldLabel>Počet dnů pro plánování</FieldLabel>
              <NumberField label="den plánování" min={0} max={MAX_PLANNING_DAYS} value={f.planningDays} onValueChange={(v) => set('planningDays')(v)} />
              <FieldDescription>Pracovní dny po konturaci, 0–{MAX_PLANNING_DAYS}. Platí od dalšího přepočtu termínů.</FieldDescription>
            </Field>
            <SwitchRow
              checked={f.requiresVerification}
              onCheckedChange={set('requiresVerification')}
              label="Ověření"
              hint="Kurzy s touto technikou projdou krokem Ověření (dozimetrické QA)."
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
