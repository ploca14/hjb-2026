import { useState, type FormEvent } from 'react'
import { Navigate } from '@tanstack/react-router'
import { Button } from '@ui-sdk/react/button'
import { Field, FieldLabel } from '@ui-sdk/react/field'
import { Input } from '@ui-sdk/react/input'
import { LoaderCircle } from 'lucide-react'
import { Logo } from '../components/brand/Logo'
import { useLogin, useMe } from './auth'

const inputClass =
  'h-10 w-full rounded-md border border-line-strong bg-surface px-3 text-body text-ink outline-none transition-[border-color,box-shadow] duration-150 ease-(--ease-out) placeholder:text-muted focus:border-ink focus:ring-2 focus:ring-ink/10'

export function LoginPage() {
  const { data: me } = useMe()
  const login = useLogin()
  const [userName, setUserName] = useState('')
  const [password, setPassword] = useState('')

  if (me) return <Navigate to="/" replace />

  const submit = (e: FormEvent) => {
    e.preventDefault()
    login.mutate({ userName, password })
  }

  return (
    <div className="flex min-h-full flex-col items-center justify-center gap-6 bg-canvas px-4 py-10">
      <form
        onSubmit={submit}
        className="flex w-full max-w-[400px] flex-col gap-5 rounded-lg border border-line bg-surface p-8 shadow-card"
      >
        <Logo />
        <h1 className="m-0 text-h2 font-semibold text-ink">Přihlášení</h1>

        <div className="flex flex-col gap-4">
          <Field className="flex flex-col gap-1.5">
            <FieldLabel className="text-small font-medium text-ink-2">Uživatelské jméno</FieldLabel>
            <Input
              id="userName"
              name="userName"
              autoComplete="username"
              required
              value={userName}
              onValueChange={(v) => setUserName(v)}
              className={inputClass}
            />
          </Field>
          <Field className="flex flex-col gap-1.5">
            <FieldLabel className="text-small font-medium text-ink-2">Heslo</FieldLabel>
            <Input
              id="password"
              name="password"
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onValueChange={(v) => setPassword(v)}
              className={inputClass}
            />
          </Field>
        </div>

        {login.isError && (
          <div role="alert" className="flex items-center gap-2 rounded-md bg-warn-bg px-3 py-2.5 text-small text-ink">
            <span aria-hidden className="size-2 shrink-0 rounded-full bg-warn" />
            Neplatné přihlašovací údaje.
          </div>
        )}

        <Button
          type="submit"
          disabled={login.isPending}
          focusableWhenDisabled
          className="relative flex h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-md border-0 bg-action px-4 text-body font-semibold text-on-strong outline-none transition-[background-color,transform] duration-150 ease-(--ease-out) hover:bg-action-hover focus-visible:ring-2 focus-visible:ring-ink focus-visible:ring-offset-2 active:scale-[0.98] data-disabled:cursor-default data-disabled:bg-action-hover"
        >
          {login.isPending && <LoaderCircle size={16} aria-hidden className="animate-spin motion-reduce:animate-none" />}
          Přihlásit se
        </Button>
      </form>
      <p className="m-0 text-caption text-muted">Demo účty: fyzik, lekar, admin</p>
    </div>
  )
}
