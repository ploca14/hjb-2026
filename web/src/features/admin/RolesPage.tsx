import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Pencil, Plus, RotateCcw, Save, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { api, unwrap, type Schemas } from '../../app/api'
import { PageHeader } from '../../components/shell/PageHeader'
import { Button, IconButton, buttonClass } from '../../components/ui/Button'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '../../components/ui/Dialog'
import { Field, FieldDescription, FieldError, FieldLabel, TextArea, TextInput } from '../../components/ui/Field'
import { Pill } from '../../components/ui/Pill'
import { toast } from '../../components/ui/toast'
import { Tooltip } from '../../components/ui/Tooltip'
import { cn } from '../../lib/cn'
import { Checkbox, ErrorNotice, TableSkeleton } from './pageKit'
import { toastError } from './toastError'

type Role = Schemas['RoleDto']

/** Role column: one width for all (wider from 1280 px), content starts at the same inset in the header, the checkboxes and the save button. */
const roleCol = 'w-40 min-w-40 pr-2 pl-4 xl:w-56 xl:min-w-56'

const userCount = (n: number) => `${n} ${n === 1 ? 'uživatel' : n >= 2 && n <= 4 ? 'uživatelé' : 'uživatelů'}`

/** Why the role can't be deleted (same rules as DELETE /api/roles/{id}), or null when it can. */
function deleteBlocker(r: Role): string | null {
  if (r.isSystem) return 'Systémová role. Aplikace ji používá podle kódu, proto nejde smazat.'
  const n = r.userCount
  if (n === 1) return 'Má přiřazeného 1 uživatele. Nejdřív ho přesuňte do jiné role.'
  if (n >= 2 && n <= 4) return `Má přiřazené ${n} uživatele. Nejdřív je přesuňte do jiné role.`
  if (n > 4) return `Má přiřazených ${n} uživatelů. Nejdřív je přesuňte do jiné role.`
  return null
}

/** Quiet danger action: ghost button in the warning colour; muted while disabled. */
const dangerGhost = 'text-warn hover:bg-warn-bg data-disabled:text-muted data-disabled:hover:bg-transparent'

/** Permission matrix: rows = permissions (grouped), columns = roles. Changes are saved per role. */
export function RolesPage() {
  const qc = useQueryClient()
  const roles = useQuery({ queryKey: ['roles'], queryFn: () => unwrap(api.GET('/api/roles')) })
  const perms = useQuery({ queryKey: ['permissions'], queryFn: () => unwrap(api.GET('/api/permissions')) })
  const [draft, setDraft] = useState<Record<number, string[]>>({})
  const [creating, setCreating] = useState(false)
  // The last edited role stays mounted while the dialog animates out (no collapse to an empty panel).
  const [editing, setEditing] = useState<Role | null>(null)
  const [editOpen, setEditOpen] = useState(false)
  const [editRun, setEditRun] = useState(0) // a fresh form on every open, even for the same role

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
              <table className="w-full border-separate border-spacing-0 text-small">
                <caption className="sr-only">Oprávnění podle rolí</caption>
                <thead>
                  <tr>
                    <th scope="col" className="sticky top-0 left-0 z-20 w-full min-w-44 border-b border-line bg-surface px-4 py-3 text-left align-top text-label font-semibold text-muted uppercase">
                      Oprávnění
                    </th>
                    {roles.data.map((r) => (
                      <th key={r.id} scope="col" className={cn(roleCol, 'sticky top-0 z-10 border-b border-line bg-surface py-3 text-left align-top font-normal')}>
                        {/* Left-aligned like the checkboxes below; the edit button sits at the same top-right spot in every column. */}
                        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-1 gap-y-0.5">
                          <span className="text-body font-semibold break-words text-ink">{r.displayName}</span>
                          <Tooltip
                            interactive
                            type="description"
                            content="Upravit roli"
                            aria-label={`Upravit roli ${r.displayName}`}
                            onClick={() => {
                              setEditing(r)
                              setEditRun((n) => n + 1)
                              setEditOpen(true)
                            }}
                            className={cn(buttonClass({ variant: 'ghost', size: 'sm' }), '-my-[3px] size-7 px-0 text-muted hover:text-ink')}
                          >
                            <Pencil aria-hidden size={15} />
                          </Tooltip>
                          <span className="col-span-2 text-caption break-words text-muted">
                            <span className="font-mono">{r.name}</span> · <span className="whitespace-nowrap">{userCount(r.userCount)}</span>
                          </span>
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
                        <td key={r.id} className={cn(roleCol, 'sticky bottom-0 z-10 border-t border-line py-3 text-left', pending ? 'bg-caution-bg' : 'bg-surface')}>
                          <div className="flex flex-col items-start gap-1.5">
                            <div className="flex items-center gap-1">
                              <Button
                                size="sm"
                                icon={Save}
                                variant={pending ? 'primary' : 'secondary'}
                                disabled={!pending || save.isPending}
                                aria-label={`Uložit roli ${r.displayName}`}
                                data-agent-confirm={`Uloží nová oprávnění role ${r.displayName}.`}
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
        <Dialog open={editOpen} onOpenChange={(open) => setEditOpen(open)}>
          <DialogContent size="sm">
            {editing && <RoleForm key={editRun} role={editing} onDone={() => setEditOpen(false)} onDeleted={drop} />}
          </DialogContent>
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
        {/* A white band with a quiet uppercase label; the label stays in view when the table scrolls sideways. */}
        <th scope="colgroup" colSpan={roles.length + 1} className="border-b border-line bg-surface px-4 pt-5 pb-2 text-left text-label font-semibold text-muted uppercase">
          <span className="sticky left-4">{group}</span>
        </th>
      </tr>
      {perms.map((p) => (
        // Hover tints every cell (the sticky name cell has its own background), so the whole row lights up.
        <tr key={p.code} className="group/row">
          <th scope="row" className="sticky left-0 z-[1] border-b border-line bg-surface px-4 py-2 text-left font-normal group-hover/row:bg-canvas">
            <div className="text-body text-ink">{p.displayName}</div>
            <div className="font-mono text-caption text-muted">{p.code}</div>
          </th>
          {roles.map((r) => {
            const on = current(r).includes(p.code)
            const changed = on !== r.permissions.includes(p.code)
            return (
              <td key={r.id} className={cn(roleCol, 'border-b border-line py-2 text-left', changed ? 'bg-caution-bg' : 'group-hover/row:bg-canvas')}>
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
function RoleForm({ role, onDone, onDeleted }: { role: Role | null; onDone: () => void; onDeleted?: (id: number) => void }) {
  const qc = useQueryClient()
  const [displayName, setDisplayName] = useState(role?.displayName ?? '')
  const [name, setName] = useState(role?.name ?? '')
  const [description, setDescription] = useState(role?.description ?? '')
  const [touched, setTouched] = useState(false)
  const codeLocked = !!role?.isSystem
  const codeError = codeLocked ? null : roleCodeError(name)
  const showCodeError = touched && !!codeError
  const blocker = role ? deleteBlocker(role) : null
  const [confirming, setConfirming] = useState(false)
  // Focus follows the swap: „Ponechat“ when the question appears, „Smazat roli“ when it goes away.
  const keepRef = useRef<HTMLButtonElement>(null)
  const deleteRef = useRef<HTMLButtonElement>(null)
  const swapped = useRef(false)
  useEffect(() => {
    if (!swapped.current) return
    ;(confirming ? keepRef : deleteRef).current?.focus()
  }, [confirming])
  const askDelete = (on: boolean) => {
    swapped.current = true
    setConfirming(on)
  }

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
  const remove = useMutation({
    mutationFn: (r: Role) => unwrap(api.DELETE('/api/roles/{id}', { params: { path: { id: r.id } } })),
    onSuccess: (_, r) => {
      // Drop the column now, while the dialog closes; the refetch confirms it.
      qc.setQueryData<Role[]>(['roles'], (rs) => rs?.filter((x) => x.id !== r.id))
      qc.invalidateQueries({ queryKey: ['roles'] })
      onDeleted?.(r.id)
      toast({ title: `Role „${r.displayName}“ smazána`, tone: 'ok' })
      onDone()
    },
    onError: () => askDelete(false),
  })
  const error = save.error ?? remove.error
  return (
    <>
      <DialogTitle>{role ? `Upravit roli: ${role.displayName}` : 'Nová role'}</DialogTitle>
      <DialogDescription>{role ? 'Oprávnění role měníte v tabulce.' : 'Role začne s oprávněním číst série. Další přidáte v tabulce.'}</DialogDescription>
      <form
        noValidate
        className="mt-5 flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault()
          if (confirming) return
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
        {error && <ErrorNotice error={error} />}
        <DialogFooter className={cn(role && 'flex-nowrap justify-between')}>
          {role && confirming ? (
            <>
              <p key="delete-question" role="alert" className="m-0 min-w-0 text-small text-ink-2">
                Smazat roli „{role.displayName}“? Tohle nejde vrátit.
              </p>
              <div key="delete-actions" className="flex shrink-0 items-center gap-2">
                <Button key="delete-keep" ref={keepRef} type="button" variant="ghost" onClick={() => askDelete(false)}>
                  Ponechat
                </Button>
                <Button
                  key="delete-confirm"
                  type="button"
                  variant="secondary"
                  icon={Trash2}
                  className="text-warn hover:bg-warn-bg"
                  aria-label={`Smazat roli ${role.displayName}`}
                  data-agent-confirm={`Smaže roli ${role.displayName}. Nejde to vrátit.`}
                  onClick={() => remove.mutateAsync(role).catch(() => undefined)}
                >
                  Smazat
                </Button>
              </div>
            </>
          ) : (
            <>
              {role &&
                (blocker ? (
                  <Tooltip
                    key="delete-blocked"
                    type="description"
                    content={blocker}
                    render={<Button type="button" variant="ghost" icon={Trash2} disabled focusableWhenDisabled className={dangerGhost} />}
                  >
                    Smazat roli
                  </Tooltip>
                ) : (
                  <Button key="delete-ask" ref={deleteRef} type="button" variant="ghost" icon={Trash2} className={dangerGhost} onClick={() => askDelete(true)}>
                    Smazat roli
                  </Button>
                ))}
              <div key="form-actions" className="flex items-center gap-2">
                <DialogClose className={buttonClass({ variant: 'secondary' })}>Zrušit</DialogClose>
                <Button type="submit" icon={role ? Save : Plus} disabled={save.isPending} data-agent-confirm={role ? `Uloží změny role ${role.displayName}.` : 'Vytvoří novou roli.'}>
                  {role ? 'Uložit' : 'Vytvořit'}
                </Button>
              </div>
            </>
          )}
        </DialogFooter>
      </form>
    </>
  )
}
