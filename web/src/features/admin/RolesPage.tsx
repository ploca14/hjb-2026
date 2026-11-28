import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus, RotateCcw, Save } from 'lucide-react'
import { useState } from 'react'
import { api, unwrap, type Schemas } from '../../app/api'
import { PageHeader } from '../../components/shell/PageHeader'
import { Button, IconButton, buttonClass } from '../../components/ui/Button'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '../../components/ui/Dialog'
import { Field, FieldDescription, FieldLabel, TextInput } from '../../components/ui/Field'
import { Pill } from '../../components/ui/Pill'
import { toast } from '../../components/ui/toast'
import { cn } from '../../lib/cn'
import { Checkbox, ErrorNotice, TableSkeleton } from './pageKit'
import { toastError } from './toastError'

type Role = Schemas['RoleDto']

/** Permission matrix: rows = permissions (grouped), columns = roles. Changes are saved per role. */
export function RolesPage() {
  const qc = useQueryClient()
  const roles = useQuery({ queryKey: ['roles'], queryFn: () => unwrap(api.GET('/api/roles')) })
  const perms = useQuery({ queryKey: ['permissions'], queryFn: () => unwrap(api.GET('/api/permissions')) })
  const [draft, setDraft] = useState<Record<number, string[]>>({})
  const [creating, setCreating] = useState(false)

  const drop = (id: number) => setDraft((d) => Object.fromEntries(Object.entries(d).filter(([k]) => Number(k) !== id)))
  const save = useMutation({
    mutationFn: (r: Role) =>
      unwrap(api.PUT('/api/roles/{id}', { params: { path: { id: r.id } }, body: { name: r.name, displayName: r.displayName, description: r.description, permissions: draft[r.id] ?? r.permissions } })),
    onSuccess: (r) => {
      drop(r.id)
      toast({ title: `Role „${r.displayName}“ uložena`, description: 'Změna platí hned, bez nového přihlášení.', tone: 'ok' })
      qc.invalidateQueries({ queryKey: ['roles'] })
      qc.invalidateQueries({ queryKey: ['me'] })
    },
    onError: (e) => toastError('Roli se nepodařilo uložit', e),
  })

  const current = (r: Role) => draft[r.id] ?? r.permissions
  const setPermission = (r: Role, code: string, on: boolean) => {
    const cur = current(r)
    const next = on ? [...new Set([...cur, code])] : cur.filter((c) => c !== code)
    const same = next.length === r.permissions.length && next.every((c) => r.permissions.includes(c))
    if (same) drop(r.id)
    else setDraft((d) => ({ ...d, [r.id]: next }))
  }
  const groups = [...new Set((perms.data ?? []).map((p) => p.group))]
  const dirty = Object.keys(draft).length

  return (
    <>
      <PageHeader
        title="Role a oprávnění"
        subtitle="Role je sada oprávnění; každý uživatel má jednu roli. Změny se ukládají po rolích."
        actions={
          <Button icon={Plus} onClick={() => setCreating(true)}>
            Nová role
          </Button>
        }
      />
      <div className="flex flex-col gap-4">
        {(roles.error || perms.error) && <ErrorNotice error={roles.error ?? perms.error} />}
        {(roles.isLoading || perms.isLoading) && <TableSkeleton rows={10} cols={5} label="Načítám role" />}
        {roles.data && perms.data && (
          <div className="overflow-hidden rounded-lg border border-line bg-surface shadow-card">
            <div className="max-h-[calc(100dvh-14rem)] overflow-auto">
              <table className="w-full min-w-[44rem] border-separate border-spacing-0 text-small">
                <caption className="sr-only">Oprávnění podle rolí</caption>
                <thead>
                  <tr>
                    <th scope="col" className="sticky top-0 left-0 z-20 border-b border-line bg-surface px-4 py-3 text-left align-bottom text-label font-semibold text-muted uppercase">
                      Oprávnění
                    </th>
                    {roles.data.map((r) => (
                      <th key={r.id} scope="col" className="sticky top-0 z-10 min-w-32 border-b border-line bg-surface px-3 py-3 text-center align-bottom font-normal">
                        <div className="text-body font-semibold text-ink">{r.displayName}</div>
                        <div className="text-caption text-muted">
                          {r.userCount} uživ.{r.isSystem && ' · systémová'}
                        </div>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {groups.map((g) => (
                    <GroupRows key={g} group={g} perms={perms.data.filter((p) => p.group === g)} roles={roles.data} current={current} onChange={setPermission} />
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <td className="sticky bottom-0 left-0 z-20 border-t border-line bg-surface px-4 py-3 text-caption text-muted">
                      {dirty ? `Neuložené změny v ${dirty === 1 ? 'jedné roli' : `${dirty} rolích`}.` : 'Vše uloženo.'}
                    </td>
                    {roles.data.map((r) => {
                      const pending = !!draft[r.id]
                      return (
                        <td key={r.id} className={cn('sticky bottom-0 z-10 border-t border-line px-3 py-3 text-center', pending ? 'bg-caution-bg' : 'bg-surface')}>
                          <div className="flex flex-col items-center gap-1.5">
                            <div className="flex items-center gap-1">
                              <Button
                                size="sm"
                                icon={Save}
                                variant={pending ? 'primary' : 'secondary'}
                                disabled={!pending || save.isPending}
                                aria-label={`Uložit roli ${r.displayName}`}
                                onClick={() => save.mutateAsync(r).catch(() => undefined)}
                              >
                                Uložit
                              </Button>
                              {pending && <IconButton size="sm" icon={RotateCcw} aria-label={`Zahodit změny role ${r.displayName}`} onClick={() => drop(r.id)} />}
                            </div>
                            {pending && <Pill tone="caution">neuloženo</Pill>}
                          </div>
                        </td>
                      )
                    })}
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        )}

        <Dialog open={creating} onOpenChange={(open) => setCreating(open)}>
          <DialogContent size="sm">{creating && <NewRole onDone={() => setCreating(false)} />}</DialogContent>
        </Dialog>
      </div>
    </>
  )
}

function GroupRows({
  group,
  perms,
  roles,
  current,
  onChange,
}: {
  group: string
  perms: Schemas['PermissionDto'][]
  roles: Role[]
  current: (r: Role) => string[]
  onChange: (r: Role, code: string, on: boolean) => void
}) {
  return (
    <>
      <tr>
        <th scope="colgroup" colSpan={roles.length + 1} className="border-b border-line bg-canvas px-4 py-2 text-left text-label font-semibold text-muted uppercase">
          {group}
        </th>
      </tr>
      {perms.map((p) => (
        <tr key={p.code} className="transition-colors duration-100 hover:bg-canvas/60 motion-reduce:transition-none">
          <th scope="row" className="sticky left-0 z-[1] border-b border-line bg-surface px-4 py-2 text-left font-normal">
            <div className="text-body text-ink">{p.displayName}</div>
            <div className="font-mono text-caption text-muted">{p.code}</div>
          </th>
          {roles.map((r) => {
            const on = current(r).includes(p.code)
            const changed = on !== r.permissions.includes(p.code)
            return (
              <td key={r.id} className={cn('border-b border-line px-3 py-2 text-center', changed && 'bg-caution-bg')}>
                <Checkbox aria-label={`${r.displayName}: ${p.displayName}`} checked={on} onCheckedChange={(v) => onChange(r, p.code, v === true)} />
              </td>
            )
          })}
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
    onSuccess: (r) => {
      toast({ title: `Role „${r.displayName}“ vytvořena`, description: 'Začíná jen se čtením sérií; oprávnění přidejte v tabulce.', tone: 'ok' })
      qc.invalidateQueries({ queryKey: ['roles'] })
      onDone()
    },
  })
  return (
    <>
      <DialogTitle>Nová role</DialogTitle>
      <DialogDescription>Role začne s oprávněním číst série. Další přidáte v tabulce.</DialogDescription>
      <form
        className="mt-5 flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault()
          create.mutate()
        }}
      >
        <Field>
          <FieldLabel>Název</FieldLabel>
          <TextInput required value={displayName} onValueChange={(v) => setDisplayName(v)} placeholder="Sestra" />
        </Field>
        <Field>
          <FieldLabel>Kód (anglicky)</FieldLabel>
          <TextInput required pattern="[A-Za-z]+" value={name} onValueChange={(v) => setName(v)} placeholder="Nurse" />
          <FieldDescription>Jen písmena bez diakritiky, např. Nurse.</FieldDescription>
        </Field>
        {create.error && <ErrorNotice error={create.error} />}
        <DialogFooter>
          <DialogClose className={buttonClass({ variant: 'secondary' })}>Zrušit</DialogClose>
          <Button type="submit" icon={Plus} disabled={create.isPending}>
            Vytvořit
          </Button>
        </DialogFooter>
      </form>
    </>
  )
}
