import { useState, type FormEvent } from 'react'
import { Navigate, useSearch } from '@tanstack/react-router'
import { Button } from '@ui-sdk/react/button'
import { Field, FieldLabel } from '@ui-sdk/react/field'
import { Input } from '@ui-sdk/react/input'
import { Toggle } from '@ui-sdk/react/toggle'
import { Eye, EyeOff, LoaderCircle } from 'lucide-react'
import { CoBrandLogo } from '../components/brand/Logo'
import { buttonClass, pressable } from '../components/ui/Button'
import { cn } from '../lib/cn'
import { useDocumentTitle } from '../lib/useDocumentTitle'
import { ApiError } from './api'
import { landingPath, useLogin, useMe } from './auth'

const inputClass =
  'h-10 w-full rounded-md border border-line-strong bg-surface px-3 text-body text-ink outline-none transition-[border-color,box-shadow] duration-150 ease-(--ease-out) placeholder:text-muted focus:border-ink focus:ring-2 focus:ring-ink/10'

/**
 * The seed accounts (DataModule.cs). This is a live demo for people trying the app, so the password is on the page and
 * each role logs in with one click.
 */
const DEMO_PASSWORD = 'Demo123!'
const DEMO_ACCOUNTS = [
  { userName: 'lekar', label: 'Lékař' },
  { userName: 'fyzik', label: 'Fyzik' },
  { userName: 'admin', label: 'Admin' },
] as const

/** Production builds pass VITE_DEMO_LOGIN=false (the release image, .github/workflows/release.yml), so the page shows only the login form. */
const SHOW_DEMO_LOGIN = import.meta.env.VITE_DEMO_LOGIN !== 'false'

/** A wrong name or password is a 401; anything else (server down, 5xx, no network) is not the person's fault. */
const loginErrorText = (e: unknown) =>
  e instanceof ApiError && (e.status === 401 || e.status === 400)
    ? 'Neplatné přihlašovací údaje.'
    : 'Server teď neodpovídá. Zkuste to za chvíli znovu.'

export function LoginPage() {
  useDocumentTitle('Přihlášení')
  const { data: me } = useMe()
  const login = useLogin()
  const back = useSearch({ from: '/login', select: (s) => s.redirect })
  const [userName, setUserName] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [demoAs, setDemoAs] = useState<string | null>(null)

  if (me) return <Navigate to={landingPath(me)} href={back} replace />

  const submit = (e: FormEvent) => {
    e.preventDefault()
    setDemoAs(null)
    login.mutate({ userName, password })
  }
  const loginAs = (demoUser: string) => {
    setDemoAs(demoUser)
    login.mutate({ userName: demoUser, password: DEMO_PASSWORD })
  }

  return (
    <div className="flex min-h-full flex-col items-center justify-center gap-6 bg-canvas px-4 py-10">
      <form
        onSubmit={submit}
        className="flex w-full max-w-[420px] flex-col gap-5 rounded-lg border border-line bg-surface p-6 shadow-card sm:p-8"
      >
        <CoBrandLogo className="mb-2 max-w-full" />
        <h1 className="m-0 text-h2 font-semibold text-ink">Přihlášení</h1>

        <div className="flex flex-col gap-4">
          <Field className="flex flex-col gap-1.5">
            <FieldLabel className="text-small font-medium text-ink-2">Uživatelské jméno</FieldLabel>
            <Input
              id="userName"
              name="userName"
              autoComplete="username"
              autoFocus
              required
              value={userName}
              onValueChange={(v) => setUserName(v)}
              className={inputClass}
            />
          </Field>
          <Field className="flex flex-col gap-1.5">
            <FieldLabel className="text-small font-medium text-ink-2">Heslo</FieldLabel>
            <div className="relative">
              <Input
                id="password"
                name="password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                required
                value={password}
                onValueChange={(v) => setPassword(v)}
                className={`${inputClass} pr-11`}
              />
              {/* A toggle keeps one name; aria-pressed says whether the password is shown. */}
              <Toggle
                aria-label="Zobrazit heslo"
                pressed={showPassword}
                onPressedChange={setShowPassword}
                className="absolute top-1 right-1 inline-flex size-8 cursor-pointer items-center justify-center rounded-sm border-0 bg-transparent text-muted outline-none transition-[color,background-color,scale] duration-150 ease-(--ease-out) hover:bg-subtle hover:text-ink focus-visible:ring-2 focus-visible:ring-ink active:scale-[0.97] data-pressed:text-ink motion-reduce:transition-none"
              >
                {showPassword ? <Eye aria-hidden size={18} strokeWidth={1.75} /> : <EyeOff aria-hidden size={18} strokeWidth={1.75} />}
              </Toggle>
            </div>
          </Field>
        </div>

        {/* The live region is always there (so the message is announced) but takes no room until a login fails: the
            negative margin cancels the form's gap, the message brings its own. */}
        <div role="alert" className="-mt-5">
          {login.isError && (
            <div className="mt-5 flex items-center gap-2 rounded-md bg-warn-bg px-3 py-2.5 text-small text-ink transition-[opacity,translate] duration-200 ease-out starting:translate-y-1 starting:opacity-0 motion-reduce:starting:translate-y-0">
              <span aria-hidden className="size-2 shrink-0 rounded-full bg-warn" />
              {loginErrorText(login.error)}
            </div>
          )}
        </div>

        <Button
          type="submit"
          data-agent-confirm="Přihlásí se zadaným jménem a heslem."
          disabled={login.isPending}
          focusableWhenDisabled
          className={cn(
            'relative flex h-10 w-full items-center justify-center gap-2 rounded-md border-0 bg-action px-4 text-body font-semibold text-on-strong outline-none hover:bg-action-hover focus-visible:ring-2 focus-visible:ring-ink focus-visible:ring-offset-2',
            pressable,
            'data-disabled:cursor-default data-disabled:bg-action-hover data-disabled:active:scale-100',
          )}
        >
          {login.isPending && !demoAs && <LoaderCircle size={16} aria-hidden className="animate-spin motion-reduce:animate-none" />}
          Přihlásit se
        </Button>

        {SHOW_DEMO_LOGIN && (
        <div className="flex flex-col gap-3">
          <p className="m-0 flex items-center gap-3 text-caption text-muted">
            <span aria-hidden className="h-px flex-1 bg-line" />
            nebo se přihlaste jako
            <span aria-hidden className="h-px flex-1 bg-line" />
          </p>
          <div className="grid grid-cols-3 gap-2">
            {DEMO_ACCOUNTS.map((a) => (
              <Button
                key={a.userName}
                type="button"
                data-agent-confirm={`Přihlásí se jako ${a.label.toLowerCase()} (demo účet ${a.userName}).`}
                disabled={login.isPending}
                focusableWhenDisabled
                onClick={() => loginAs(a.userName)}
                className={cn(buttonClass({ variant: 'secondary' }), 'w-full gap-2 px-3', 'data-disabled:cursor-default data-disabled:active:scale-100')}
              >
                {login.isPending && demoAs === a.userName && (
                  <LoaderCircle size={16} aria-hidden className="animate-spin motion-reduce:animate-none" />
                )}
                {a.label}
              </Button>
            ))}
          </div>
        </div>
        )}
      </form>
      {SHOW_DEMO_LOGIN && (
        <p className="m-0 text-center text-caption text-muted">
          Živé demo. Účty lekar, fyzik a admin mají heslo{' '}
          <span className="font-mono text-ink-2 select-all">{DEMO_PASSWORD}</span>
        </p>
      )}
    </div>
  )
}
