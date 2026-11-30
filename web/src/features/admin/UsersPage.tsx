import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Switch, SwitchThumb } from '@ui-sdk/react/switch'
import { Plus, Save, Users } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { useUrlState, useUrlText } from '../../lib/useUrlState'
import { api, unwrap, type Schemas } from '../../app/api'
import { PageHeader } from '../../components/shell/PageHeader'
import { DataTable, type DataTableColumn } from '../../components/table/DataTable'
import { Avatar } from '../../components/ui/Avatar'
import { Button, buttonClass } from '../../components/ui/Button'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '../../components/ui/Dialog'
import { Field, FieldDescription, FieldLabel, TextInput } from '../../components/ui/Field'
import { FilterChips } from '../../components/ui/FilterChips'
import { Pill } from '../../components/ui/Pill'
import { SearchField } from '../../components/ui/SearchField'
import { Select } from '../../components/ui/Select'
import { toast } from '../../components/ui/toast'
import { EmptyState, ErrorNotice, TableSkeleton } from './pageKit'

type User = Schemas['UserDto']
type Form = { firstName: string; lastName: string; roleId: string; userName: string; password: string; email: string; externalId: string; isActive: boolean }
const empty: Form = { firstName: '', lastName: '', roleId: '', userName: '', password: '', email: '', externalId: '', isActive: true }

const columns: DataTableColumn<User>[] = [
  {
    id: 'name',
    header: 'Jméno',
    sortValue: (u) => `${u.lastName} ${u.firstName}`,
    text: (u) => u.displayName,
    cell: (u) => (
      <div className="flex items-center gap-3">
        <Avatar name={u.displayName} size="sm" />
        <div className="flex flex-col leading-tight">
          <span className="font-semibold">{u.displayName}</span>
          {u.legacyKey && <span className="text-caption text-muted">Access: {u.legacyKey}</span>}
        </div>
      </div>
    ),
  },
  {
    id: 'login',
    header: 'Přihlášení',
    sortValue: (u) => u.userName,
    text: (u) => u.userName ?? 'bez přihlášení',
    cell: (u) => u.userName ?? <span className="text-muted">bez přihlášení</span>,
  },
  { id: 'role', header: 'Role', sortValue: (u) => u.roleDisplayName, cell: (u) => u.roleDisplayName },
  {
    id: 'aria',
    header: 'ARIA ID',
    headerHint: 'Identifikátor uživatele v ARIA; posílá se při přiřazení kroku. Bez něj se úkol do ARIA nepropíše.',
    sortValue: (u) => u.externalId,
    text: (u) => u.externalId ?? 'chybí',
    cell: (u) => (u.externalId ? <span className="font-mono text-caption">{u.externalId}</span> : <Pill tone="caution">chybí</Pill>),
  },
  { id: 'email', header: 'E-mail', sortValue: (u) => u.email, cell: (u) => u.email ?? <span className="text-muted">–</span> },
  {
    id: 'active',
    header: 'Stav',
    sortValue: (u) => (u.isActive ? 0 : 1),
    text: (u) => (u.isActive ? 'aktivní' : 'neaktivní'),
    cell: (u) => (u.isActive ? <Pill tone="ok">aktivní</Pill> : <Pill tone="outline">neaktivní</Pill>),
  },
]

export function UsersPage() {
  const users = useQuery({ queryKey: ['users'], queryFn: () => unwrap(api.GET('/api/users')) })
  const roles = useQuery({ queryKey: ['roles'], queryFn: () => unwrap(api.GET('/api/roles')) })
  const [editing, setEditing] = useState<User | 'new' | null>(null)
  const [scope, setScope] = useUrlState<'all' | 'login'>('f', 'all', ['all', 'login'])
  const [q, setQ] = useUrlText('q')
  const all = users.data ?? []
  const list = all
    .filter((u) => scope === 'all' || u.canLogin)
    .filter((u) => !q || `${u.displayName} ${u.userName ?? ''} ${u.externalId ?? ''}`.toLowerCase().includes(q.toLowerCase()))

  return (
    <>
      <PageHeader
        title="Uživatelé"
        subtitle="Lékaři, fyzici a správci; ARIA ID se posílá při přiřazení kroku"
        actions={
          <Button icon={Plus} onClick={() => setEditing('new')}>
            Nový uživatel
          </Button>
        }
      />
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <FilterChips
            label="Uživatelé"
            value={scope}
            onValueChange={setScope}
            options={[
              { value: 'all', label: 'Všichni', count: all.length },
              { value: 'login', label: 'S přihlášením', count: all.filter((u) => u.canLogin).length },
            ]}
          />
          <SearchField label="Hledat uživatele" placeholder="Jméno, login nebo ARIA ID…" value={q} onValueChange={setQ} className="w-full sm:ml-auto sm:w-72" />
        </div>
        {users.error && <ErrorNotice error={users.error} />}
        {users.isLoading && <TableSkeleton cols={6} />}
        {users.data && (
          <DataTable
            label="Uživatelé"
            columns={columns}
            rows={list}
            getRowId={(u) => u.id}
            rowLabel={(u) => u.displayName}
            defaultSort={{ column: 'name', direction: 'asc' }}
            onOpenRow={(u) => setEditing(u)}
            maxHeight="calc(100dvh - 15rem)"
            rowClassName={(u) => (u.isActive ? undefined : 'text-muted [&_td]:text-muted')}
            empty={<EmptyState icon={Users} title="Nikoho jsme nenašli" hint={q ? `Žádný uživatel neodpovídá „${q}“.` : undefined} />}
          />
        )}
        <p className="m-0 text-caption text-muted">Kliknutím na řádek uživatele upravíte.</p>
      </div>

      <Dialog open={editing !== null} onOpenChange={(open) => !open && setEditing(null)}>
        <DialogContent size="lg">
          {editing && (
            <UserForm
              key={editing === 'new' ? 'new' : editing.id}
              user={editing === 'new' ? null : editing}
              roles={roles.data ?? []}
              onDone={() => setEditing(null)}
            />
          )}
        </DialogContent>
      </Dialog>
    </>
  )
}

/** The role a form is fixed to (Číselníky → Lékaři / Fyzici): no role picker, a new person gets this role. */
export type FixedRole = { id: number; add: string }

/** Create or edit a person. Also used by Číselníky → Lékaři and Fyzici with `fixedRole`. */
export function UserForm({ user, roles, fixedRole, onDone }: { user: User | null; roles: Schemas['RoleDto'][]; fixedRole?: FixedRole; onDone: () => void }) {
  const qc = useQueryClient()
  const [f, setF] = useState<Form>(
    user
      ? { firstName: user.firstName, lastName: user.lastName, roleId: String(user.roleId), userName: user.userName ?? '', password: '', email: user.email ?? '', externalId: user.externalId ?? '', isActive: user.isActive }
      : { ...empty, roleId: fixedRole ? String(fixedRole.id) : '' },
  )
  const save = useMutation({
    mutationFn: () =>
      user
        ? unwrap(api.PUT('/api/users/{id}', { params: { path: { id: user.id } }, body: { firstName: f.firstName, lastName: f.lastName, roleId: Number(f.roleId), email: f.email || null, externalId: f.externalId || null, isActive: f.isActive, password: f.password || null } }))
        : unwrap(api.POST('/api/users', { body: { firstName: f.firstName, lastName: f.lastName, roleId: Number(f.roleId), userName: f.userName || null, password: f.password || null, email: f.email || null, externalId: f.externalId || null } })),
    onSuccess: () => {
      toast({ title: user ? 'Uživatel uložen' : 'Uživatel vytvořen', description: `${f.lastName} ${f.firstName}`, tone: 'ok' })
      qc.invalidateQueries({ queryKey: ['users'] })
      qc.invalidateQueries({ queryKey: ['lookups'] })
      onDone()
    },
  })
  const submit = (e: FormEvent) => {
    e.preventDefault()
    save.mutate()
  }
  const set = (key: keyof Form) => (value: string) => setF((prev) => ({ ...prev, [key]: value }))

  return (
    <>
      <DialogTitle>{user ? `Upravit: ${user.displayName}` : fixedRole ? fixedRole.add : 'Nový uživatel'}</DialogTitle>
      <DialogDescription>
        {user ? 'Změna role platí hned, bez nového přihlášení.' : 'Bez uživatelského jména vznikne osoba, kterou lze jen přiřazovat ke krokům.'}
      </DialogDescription>
      <form onSubmit={submit} className="mt-5 grid gap-4 sm:grid-cols-2">
        <Field>
          <FieldLabel>Příjmení</FieldLabel>
          <TextInput required value={f.lastName} onValueChange={set('lastName')} />
        </Field>
        <Field>
          <FieldLabel>Jméno</FieldLabel>
          <TextInput required value={f.firstName} onValueChange={set('firstName')} />
        </Field>
        {!fixedRole && (
          <Field>
            <FieldLabel>Role</FieldLabel>
            <Select
              size="md"
              required
              placeholder="Vyberte roli"
              value={f.roleId || null}
              onValueChange={(v) => set('roleId')(v ?? '')}
              options={roles.map((r) => ({ value: String(r.id), label: r.displayName }))}
            />
          </Field>
        )}
        <Field>
          <FieldLabel>ARIA ID (DoctorId)</FieldLabel>
          <TextInput maxLength={16} placeholder="např. DR017" value={f.externalId} onValueChange={set('externalId')} />
        </Field>
        <Field disabled={!!user}>
          <FieldLabel>Uživatelské jméno</FieldLabel>
          <TextInput value={f.userName} onValueChange={set('userName')} placeholder={user ? undefined : 'prázdné = bez přihlášení'} />
          {user && <FieldDescription>Uživatelské jméno nejde změnit.</FieldDescription>}
        </Field>
        <Field>
          <FieldLabel>{user ? 'Nové heslo (nepovinné)' : 'Heslo'}</FieldLabel>
          <TextInput type="password" autoComplete="new-password" value={f.password} onValueChange={set('password')} />
          <FieldDescription>Alespoň 12 znaků. Uživatel si ho při prvním přihlášení změní.</FieldDescription>
        </Field>
        <Field>
          <FieldLabel>E-mail</FieldLabel>
          <TextInput type="email" value={f.email} onValueChange={set('email')} />
        </Field>
        {user && (
          <label className="flex cursor-pointer items-center gap-3 self-end pb-2 text-body">
            <Switch
              checked={f.isActive}
              onCheckedChange={(v) => setF((prev) => ({ ...prev, isActive: v }))}
              className="relative inline-flex h-6 w-10 shrink-0 cursor-pointer items-center rounded-full bg-line-strong p-0.5 transition-colors duration-150 ease-out outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-ink data-checked:bg-ink motion-reduce:transition-none"
            >
              <SwitchThumb className="block size-5 rounded-full bg-surface shadow-card transition-[translate] duration-150 ease-out data-checked:translate-x-4 motion-reduce:transition-none" />
            </Switch>
            Aktivní
          </label>
        )}
        {save.error && <ErrorNotice error={save.error} className="sm:col-span-2" />}
        <DialogFooter className="sm:col-span-2">
          <DialogClose className={buttonClass({ variant: 'secondary' })}>Zrušit</DialogClose>
          <Button type="submit" icon={Save} disabled={save.isPending} data-agent-confirm={user ? `Uloží změny uživatele ${user.displayName}.` : 'Založí nového uživatele.'}>
            Uložit
          </Button>
        </DialogFooter>
      </form>
    </>
  )
}
