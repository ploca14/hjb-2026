import { useNavigate } from '@tanstack/react-router'
import { KeyRound } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { landingPath, useChangePassword, useMe } from '../../app/auth'
import { PageHeader } from '../../components/shell/PageHeader'
import { Button } from '../../components/ui/Button'
import { ButtonLink } from '../../components/ui/ButtonLink'
import { Field, FieldDescription, FieldLabel, TextInput } from '../../components/ui/Field'
import { toast } from '../../components/ui/toast'
import { ErrorNotice } from '../admin/pageKit'

/** Mirrors the server's policy (AuthModule.MinPasswordLength); the server has the last word. */
const MIN_LENGTH = 12

/**
 * „Změna hesla“: current + new password, for everybody (user menu). After an admin set or reset a password, or for the
 * first login of the seeded admin, the server demands it before anything else (`mustChangePassword`): then it is the
 * only page, with a notice instead of a cancel button.
 */
export function ChangePasswordPage() {
  const { data: me } = useMe()
  const navigate = useNavigate()
  const change = useChangePassword()
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [repeat, setRepeat] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  const forced = !!me?.mustChangePassword

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (next.length < MIN_LENGTH) return setProblem(`Nové heslo musí mít alespoň ${MIN_LENGTH} znaků.`)
    if (next !== repeat) return setProblem('Nová hesla se neshodují.')
    if (next === current) return setProblem('Nové heslo musí být jiné než současné.')
    setProblem(null)
    change.mutate(
      { currentPassword: current, newPassword: next },
      {
        onSuccess: (updated) => {
          toast({ title: 'Heslo je změněné.', tone: 'ok' })
          void navigate({ to: updated ? landingPath(updated) : '/', replace: true })
        },
      },
    )
  }

  return (
    <>
      <PageHeader
        title="Změna hesla"
        subtitle={forced ? 'Než budete pokračovat, zvolte si vlastní heslo.' : 'Ostatní přihlášení tohoto účtu se odhlásí.'}
      />
      <form onSubmit={submit} className="flex max-w-md flex-col gap-4 rounded-lg border border-line bg-surface p-5 shadow-card">
        {forced && (
          <div role="note" className="flex items-start gap-2 rounded-md bg-warn-bg px-3 py-2.5 text-small text-ink">
            <span aria-hidden className="mt-1.5 size-2 shrink-0 rounded-full bg-warn" />
            Heslo vám nastavil správce nebo je to první přihlášení. Do aplikace se dostanete po jeho změně.
          </div>
        )}
        <Field>
          <FieldLabel>Současné heslo</FieldLabel>
          <TextInput type="password" autoComplete="current-password" autoFocus required value={current} onValueChange={setCurrent} />
        </Field>
        <Field>
          <FieldLabel>Nové heslo</FieldLabel>
          <TextInput type="password" autoComplete="new-password" required value={next} onValueChange={setNext} />
          <FieldDescription>Alespoň {MIN_LENGTH} znaků. Dobře funguje věta nebo několik slov.</FieldDescription>
        </Field>
        <Field>
          <FieldLabel>Nové heslo znovu</FieldLabel>
          <TextInput type="password" autoComplete="new-password" required value={repeat} onValueChange={setRepeat} />
        </Field>
        {problem && (
          <div role="alert" className="rounded-md bg-warn-bg px-3 py-2.5 text-small text-ink">
            {problem}
          </div>
        )}
        {change.error && <ErrorNotice error={change.error} />}
        <div className="flex flex-wrap justify-end gap-2">
          {!forced && (
            <ButtonLink variant="secondary" to="/">
              Zrušit
            </ButtonLink>
          )}
          <Button
            type="submit"
            icon={KeyRound}
            disabled={change.isPending}
            data-agent-confirm={`Změní heslo uživatele ${me?.displayName ?? ''} a odhlásí ostatní přihlášení.`}
          >
            Změnit heslo
          </Button>
        </div>
      </form>
    </>
  )
}
