import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { api, unwrap, type Schemas } from '../../app/api'
import { Badge } from '../../ui/Badge'
import { Button } from '../../ui/Button'
import { Card } from '../../ui/Card'
import { inputClass } from '../../ui/inputs'
import { PageHeader } from '../../ui/PageHeader'
import { ErrorBox, Loading } from '../../ui/States'

type Role = Schemas['RoleDto']

/** Permission matrix: rows = permissions (grouped), columns = roles. Changes are saved per role. */
export function RolesPage() {
  const qc = useQueryClient()
  const roles = useQuery({ queryKey: ['roles'], queryFn: () => unwrap(api.GET('/api/roles')) })
  const perms = useQuery({ queryKey: ['permissions'], queryFn: () => unwrap(api.GET('/api/permissions')) })
  const [draft, setDraft] = useState<Record<number, string[]>>({})
  const [saved, setSaved] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)

  const save = useMutation({
    mutationFn: (r: Role) =>
      unwrap(api.PUT('/api/roles/{id}', { params: { path: { id: r.id } }, body: { name: r.name, displayName: r.displayName, description: r.description, permissions: draft[r.id] ?? r.permissions } })),
    onSuccess: (r) => {
      setDraft((d) => Object.fromEntries(Object.entries(d).filter(([k]) => Number(k) !== r.id)))
      setSaved(`Role „${r.displayName}“ uložena. Změna platí hned, bez nového přihlášení.`)
      qc.invalidateQueries({ queryKey: ['roles'] })
      qc.invalidateQueries({ queryKey: ['me'] })
    },
  })

  const current = (r: Role) => draft[r.id] ?? r.permissions
  const toggle = (r: Role, code: string) => {
    setSaved(null)
    const cur = current(r)
    setDraft({ ...draft, [r.id]: cur.includes(code) ? cur.filter((c) => c !== code) : [...cur, code] })
  }
  const groups = [...new Set((perms.data ?? []).map((p) => p.group))]

  return (
    <div>
      <PageHeader title="Role a oprávnění" subtitle="Role je sada oprávnění; každý uživatel má jednu roli" actions={<Button onClick={() => setCreating(true)}>+ Nová role</Button>} />
      {creating && <NewRole onDone={() => setCreating(false)} />}
      {saved && <div className="mb-3 rounded-md border border-ok/30 bg-ok-bg px-3 py-2 text-sm text-ok" role="status">{saved}</div>}
      {save.error && <div className="mb-3"><ErrorBox error={save.error} /></div>}
      {(roles.error || perms.error) && <ErrorBox error={roles.error ?? perms.error} />}
      {(roles.isLoading || perms.isLoading) && <Loading />}
      {roles.data && perms.data && (
        <div className="overflow-x-auto rounded-lg border border-line bg-white">
          <table className="w-full min-w-[40rem] text-sm">
            <thead className="border-b border-line bg-canvas">
              <tr>
                <th className="px-3 py-2 text-left text-xs uppercase tracking-wide text-muted">Oprávnění</th>
                {roles.data.map((r) => (
                  <th key={r.id} className="px-2 py-2 text-center">
                    <div className="font-bold">{r.displayName}</div>
                    <div className="text-xs font-normal text-muted">
                      {r.userCount} uživ.{r.isSystem && ' · systémová'}
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {groups.map((g) => (
                <GroupRows key={g} group={g} perms={perms.data.filter((p) => p.group === g)} roles={roles.data} current={current} toggle={toggle} />
              ))}
              <tr className="bg-canvas">
                <td className="px-3 py-2 text-xs text-muted">Změny se ukládají po rolích.</td>
                {roles.data.map((r) => (
                  <td key={r.id} className="px-2 py-2 text-center">
                    <Button className="px-3 py-1" disabled={!draft[r.id] || save.isPending} onClick={() => save.mutate(r)}>
                      Uložit
                    </Button>
                    {draft[r.id] && <div className="mt-1"><Badge tone="warn">neuloženo</Badge></div>}
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

function GroupRows({ group, perms, roles, current, toggle }: { group: string; perms: Schemas['PermissionDto'][]; roles: Role[]; current: (r: Role) => string[]; toggle: (r: Role, code: string) => void }) {
  return (
    <>
      <tr className="border-b border-line bg-canvas/60">
        <th colSpan={roles.length + 1} className="px-3 py-1.5 text-left text-xs font-bold uppercase tracking-wide text-muted">
          {group}
        </th>
      </tr>
      {perms.map((p) => (
        <tr key={p.code} className="border-b border-line">
          <td className="px-3 py-1.5">
            {p.displayName}
            <div className="font-mono text-xs text-muted">{p.code}</div>
          </td>
          {roles.map((r) => (
            <td key={r.id} className="px-2 py-1.5 text-center">
              <input type="checkbox" className="h-4 w-4 accent-action" aria-label={`${r.displayName}: ${p.displayName}`} checked={current(r).includes(p.code)} onChange={() => toggle(r, p.code)} />
            </td>
          ))}
        </tr>
      ))}
    </>
  )
}

function NewRole({ onDone }: { onDone: () => void }) {
  const qc = useQueryClient()
  const [name, setName] = useState('')
  const [displayName, setDisplayName] = useState('')
  const create = useMutation({
    mutationFn: () => unwrap(api.POST('/api/roles', { body: { name, displayName, description: null, permissions: ['series.read'] } })),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['roles'] })
      onDone()
    },
  })
  return (
    <Card className="mb-4">
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          create.mutate()
        }}
      >
        <label className="flex flex-col gap-1 text-sm">
          <span className="text-muted">Kód (anglicky)</span>
          <input className={inputClass} required pattern="[A-Za-z]+" value={name} onChange={(e) => setName(e.target.value)} placeholder="Nurse" />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          <span className="text-muted">Název</span>
          <input className={inputClass} required value={displayName} onChange={(e) => setDisplayName(e.target.value)} placeholder="Sestra" />
        </label>
        <Button type="submit" disabled={create.isPending}>Vytvořit</Button>
        <Button type="button" variant="ghost" onClick={onDone}>Zrušit</Button>
        {create.error && <div className="w-full"><ErrorBox error={create.error} /></div>}
      </form>
    </Card>
  )
}
