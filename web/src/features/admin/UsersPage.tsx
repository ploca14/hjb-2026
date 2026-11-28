import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { api, unwrap, type Schemas } from '../../app/api'
import { Badge } from '../../ui/Badge'
import { Button } from '../../ui/Button'
import { Card } from '../../ui/Card'
import { Chip } from '../../ui/Chip'
import { inputClass } from '../../ui/inputs'
import { PageHeader } from '../../ui/PageHeader'
import { ErrorBox, Loading } from '../../ui/States'

type User = Schemas['UserDto']
type Form = { firstName: string; lastName: string; roleId: string; userName: string; password: string; email: string; externalId: string; isActive: boolean }
const empty: Form = { firstName: '', lastName: '', roleId: '', userName: '', password: '', email: '', externalId: '', isActive: true }

export function UsersPage() {
  const users = useQuery({ queryKey: ['users'], queryFn: () => unwrap(api.GET('/api/users')) })
  const roles = useQuery({ queryKey: ['roles'], queryFn: () => unwrap(api.GET('/api/roles')) })
  const [editing, setEditing] = useState<User | 'new' | null>(null)
  const [onlyLogin, setOnlyLogin] = useState(false)
  const [q, setQ] = useState('')
  const list = (users.data ?? [])
    .filter((u) => !onlyLogin || u.canLogin)
    .filter((u) => !q || `${u.displayName} ${u.userName ?? ''} ${u.externalId ?? ''}`.toLowerCase().includes(q.toLowerCase()))

  return (
    <div>
      <PageHeader title="Uživatelé" subtitle="Lékaři, fyzici a správci; ARIA ID se posílá při přiřazení kroku" actions={<Button onClick={() => setEditing('new')}>+ Nový uživatel</Button>} />
      {editing && <UserForm key={editing === 'new' ? 'new' : editing.id} user={editing === 'new' ? null : editing} roles={roles.data ?? []} onDone={() => setEditing(null)} />}
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Chip active={!onlyLogin} onClick={() => setOnlyLogin(false)}>Všichni</Chip>
        <Chip active={onlyLogin} onClick={() => setOnlyLogin(true)}>S přihlášením</Chip>
        <input type="search" placeholder="Hledat…" aria-label="Hledat uživatele" className={`${inputClass} w-full sm:w-56`} value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {users.error && <ErrorBox error={users.error} />}
      {users.isLoading && <Loading />}
      {users.data && (
        <div className="overflow-x-auto rounded-lg border border-line bg-white">
          <table className="w-full min-w-[44rem] text-sm">
            <thead className="border-b border-line bg-canvas text-left text-xs uppercase tracking-wide text-muted">
              <tr>
                <th className="px-3 py-2">Jméno</th>
                <th className="px-2 py-2">Přihlášení</th>
                <th className="px-2 py-2">Role</th>
                <th className="px-2 py-2">ARIA ID</th>
                <th className="px-2 py-2">Stav</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody>
              {list.map((u) => (
                <tr key={u.id} className={`border-b border-line last:border-b-0 ${u.isActive ? '' : 'text-muted'}`}>
                  <td className="px-3 py-2">
                    <div className="font-bold">{u.displayName}</div>
                    {u.legacyKey && <div className="text-xs text-muted">Access: {u.legacyKey}</div>}
                  </td>
                  <td className="px-2 py-2">{u.userName ?? <span className="text-muted">bez přihlášení</span>}</td>
                  <td className="px-2 py-2">{u.roleDisplayName}</td>
                  <td className="px-2 py-2 font-mono text-xs">{u.externalId ?? <Badge tone="warn">chybí</Badge>}</td>
                  <td className="px-2 py-2">{u.isActive ? <Badge tone="ok">aktivní</Badge> : <Badge tone="muted">neaktivní</Badge>}</td>
                  <td className="px-3 py-2 text-right">
                    <Button variant="ghost" className="px-2 py-1" onClick={() => setEditing(u)}>
                      Upravit
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

function UserForm({ user, roles, onDone }: { user: User | null; roles: Schemas['RoleDto'][]; onDone: () => void }) {
  const qc = useQueryClient()
  const [f, setF] = useState<Form>(
    user
      ? { firstName: user.firstName, lastName: user.lastName, roleId: String(user.roleId), userName: user.userName ?? '', password: '', email: user.email ?? '', externalId: user.externalId ?? '', isActive: user.isActive }
      : empty,
  )
  const save = useMutation({
    mutationFn: () =>
      user
        ? unwrap(api.PUT('/api/users/{id}', { params: { path: { id: user.id } }, body: { firstName: f.firstName, lastName: f.lastName, roleId: Number(f.roleId), email: f.email || null, externalId: f.externalId || null, isActive: f.isActive, password: f.password || null } }))
        : unwrap(api.POST('/api/users', { body: { firstName: f.firstName, lastName: f.lastName, roleId: Number(f.roleId), userName: f.userName || null, password: f.password || null, email: f.email || null, externalId: f.externalId || null } })),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['users'] })
      qc.invalidateQueries({ queryKey: ['lookups'] })
      onDone()
    },
  })
  const submit = (e: FormEvent) => {
    e.preventDefault()
    save.mutate()
  }
  const text = (key: keyof Form, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <label className="flex flex-col gap-1 text-sm">
      <span className="text-muted">{label}</span>
      <input className={inputClass} value={f[key] as string} onChange={(e) => setF({ ...f, [key]: e.target.value })} {...props} />
    </label>
  )
  return (
    <Card className="mb-4">
      <h2 className="mb-3 font-bold">{user ? `Upravit: ${user.displayName}` : 'Nový uživatel'}</h2>
      <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {text('lastName', 'Příjmení', { required: true })}
        {text('firstName', 'Jméno', { required: true })}
        <label className="flex flex-col gap-1 text-sm">
          <span className="text-muted">Role</span>
          <select className={inputClass} required value={f.roleId} onChange={(e) => setF({ ...f, roleId: e.target.value })}>
            <option value="">–</option>
            {roles.map((r) => (
              <option key={r.id} value={r.id}>
                {r.displayName}
              </option>
            ))}
          </select>
        </label>
        {text('externalId', 'ARIA ID (DoctorId)', { maxLength: 16, placeholder: 'např. DR017' })}
        {text('userName', 'Uživatelské jméno', { disabled: !!user, placeholder: user ? undefined : 'prázdné = bez přihlášení' })}
        {text('password', user ? 'Nové heslo (nepovinné)' : 'Heslo', { type: 'password', autoComplete: 'new-password' })}
        {text('email', 'E-mail', { type: 'email' })}
        {user && (
          <label className="flex items-center gap-2 self-end pb-2 text-sm">
            <input type="checkbox" checked={f.isActive} onChange={(e) => setF({ ...f, isActive: e.target.checked })} />
            Aktivní
          </label>
        )}
        <div className="flex items-center gap-2 sm:col-span-2 lg:col-span-4">
          <Button type="submit" disabled={save.isPending}>
            Uložit
          </Button>
          <Button type="button" variant="ghost" onClick={onDone}>
            Zrušit
          </Button>
        </div>
        {save.error && <div className="sm:col-span-2 lg:col-span-4"><ErrorBox error={save.error} /></div>}
      </form>
    </Card>
  )
}
