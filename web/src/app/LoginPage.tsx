import { useState, type FormEvent } from 'react'
import { Navigate } from '@tanstack/react-router'
import { Button } from '../ui/Button'
import { useLogin, useMe } from './auth'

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
    <div className="flex min-h-full items-center justify-center p-4">
      <form onSubmit={submit} className="w-full max-w-sm rounded-lg border border-line bg-white p-6 shadow-sm">
        <div className="mb-6 flex items-center gap-2">
          <span className="h-6 w-1.5 rounded bg-brand" aria-hidden />
          <h1 className="text-xl font-bold">RT-CareFlow</h1>
        </div>
        <label className="mb-1 block text-sm font-bold" htmlFor="userName">
          Uživatelské jméno
        </label>
        <input
          id="userName"
          autoComplete="username"
          className="mb-4 w-full rounded-md border border-line px-3 py-2 focus:border-action focus:outline-none"
          value={userName}
          onChange={(e) => setUserName(e.target.value)}
        />
        <label className="mb-1 block text-sm font-bold" htmlFor="password">
          Heslo
        </label>
        <input
          id="password"
          type="password"
          autoComplete="current-password"
          className="mb-4 w-full rounded-md border border-line px-3 py-2 focus:border-action focus:outline-none"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        {login.isError && (
          <p className="mb-4 rounded-md bg-warn-bg px-3 py-2 text-sm text-warn" role="alert">
            Neplatné přihlašovací údaje.
          </p>
        )}
        <Button type="submit" className="w-full" disabled={login.isPending}>
          Přihlásit se
        </Button>
      </form>
    </div>
  )
}
