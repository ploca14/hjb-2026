import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Pencil, Plus, RotateCcw, Save } from 'lucide-react'
import { useState } from 'react'
import { api, unwrap, type Schemas } from '../../app/api'
import { PageHeader } from '../../components/shell/PageHeader'
import { Button, IconButton, buttonClass } from '../../components/ui/Button'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '../../components/ui/Dialog'
import { Field, FieldDescription, FieldError, FieldLabel, TextArea, TextInput } from '../../components/ui/Field'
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
  const [editing, setEditing] = useState<Role | null>(null)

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
                        <div className="flex items-center justify-center gap-0.5">
                          <span className="text-body font-semibold text-ink">{r.displayName}</span>
                          <IconButton size="sm" icon={Pencil} aria-label={`Upravit roli ${r.displayName}`} onClick={() => setEditing(r)} className="-my-1.5 size-7" />
                        </div>
                        <div className="font-mono text-caption text-muted">{r.name}</div>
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
          <DialogContent size="sm">{creating && <RoleForm role={null} onDone={() => setCreating(false)} />}</DialogContent>
        </Dialog>
        <Dialog open={editing !== null} onOpenChange={(open) => !open && setEditing(null)}>
          <DialogContent size="sm">{editing && <RoleForm key={editing.id} role={editing} onDone={() => setEditing(null)} />}</DialogContent>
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

/** Mirror of UserAdminService.RoleCodePattern: letters without diacritics, single hyphens between them; case is kept. */
const ROLE_CODE = /^[A-Za-z]+(-[A-Za-z]+)*$/
const ROLE_CODE_MAX = 50

function roleCodeError(code: string): string | null {
  const c = code.trim()
  if (!c) return 'Kód je povinný.'
  if (c.length > ROLE_CODE_MAX) return `Kód může mít nejvýš ${ROLE_CODE_MAX} znaků.`
  if (!ROLE_CODE.test(c)) return 'Jen písmena bez diakritiky a pomlčky mezi nimi, např. Nurse nebo senior-physicist.'
  return null
}

/** New role (starts with series.read) or the name, code and description of an existing one. Permissions stay in the table. */
function RoleForm({ role, onDone }: { role: Role | null; onDone: () => void }) {
  const qc = useQueryClient()
  const [displayName, setDisplayName] = useState(role?.displayName ?? '')
  const [name, setName] = useState(role?.name ?? '')
  const [description, setDescription] = useState(role?.description ?? '')
  const [touched, setTouched] = useState(false)
  const codeLocked = !!role?.isSystem
  const codeError = codeLocked ? null : roleCodeError(name)
  const showCodeError = touched && !!codeError

  const save = useMutation({
    mutationFn: () => {
      const body = { name: name.trim(), displayName: displayName.trim(), description: description.trim() || null }
      return role
        ? unwrap(api.PUT('/api/roles/{id}', { params: { path: { id: role.id } }, body: { ...body, permissions: role.permissions } }))
        : unwrap(api.POST('/api/roles', { body: { ...body, permissions: ['series.read'] } }))
    },
    onSuccess: (r) => {
      toast(
        role
          ? { title: `Role „${r.displayName}“ uložena`, tone: 'ok' }
          : { title: `Role „${r.displayName}“ vytvořena`, description: 'Začíná jen se čtením sérií; oprávnění přidejte v tabulce.', tone: 'ok' },
      )
      qc.invalidateQueries({ queryKey: ['roles'] })
      qc.invalidateQueries({ queryKey: ['users'] })
      qc.invalidateQueries({ queryKey: ['me'] })
      onDone()
    },
  })
  return (
    <>
      <DialogTitle>{role ? `Upravit roli: ${role.displayName}` : 'Nová role'}</DialogTitle>
      <DialogDescription>{role ? 'Oprávnění role měníte v tabulce.' : 'Role začne s oprávněním číst série. Další přidáte v tabulce.'}</DialogDescription>
      <form
        noValidate
        className="mt-5 flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault()
          setTouched(true)
          if (!codeError && displayName.trim()) save.mutate()
        }}
      >
        <Field invalid={touched && !displayName.trim()}>
          <FieldLabel>Název</FieldLabel>
          <TextInput required maxLength={100} value={displayName} onValueChange={(v) => setDisplayName(v)} placeholder="Sestra" />
          {touched && !displayName.trim() && <FieldError match>Název je povinný.</FieldError>}
        </Field>
        <Field disabled={codeLocked} invalid={showCodeError}>
          <FieldLabel>Kód (anglicky)</FieldLabel>
          <TextInput required maxLength={ROLE_CODE_MAX} value={name} onValueChange={(v) => setName(v)} onBlur={() => setTouched(true)} placeholder="Nurse" className="font-mono" />
          {codeLocked ? (
            <FieldDescription>Systémovou roli používá aplikace podle kódu (kroky, seed), proto kód nejde změnit.</FieldDescription>
          ) : showCodeError ? (
            <FieldError match>{codeError}</FieldError>
          ) : (
            <FieldDescription>Jen písmena bez diakritiky a pomlčky, např. Nurse nebo senior-physicist.</FieldDescription>
          )}
        </Field>
        <Field>
          <FieldLabel>Popis</FieldLabel>
          <TextArea value={description} onValueChange={(v) => setDescription(v)} placeholder="nepovinné" />
        </Field>
        {save.error && <ErrorNotice error={save.error} />}
        <DialogFooter>
          <DialogClose className={buttonClass({ variant: 'secondary' })}>Zrušit</DialogClose>
          <Button type="submit" icon={role ? Save : Plus} disabled={save.isPending}>
            {role ? 'Uložit' : 'Vytvořit'}
          </Button>
        </DialogFooter>
      </form>
    </>
  )
}
