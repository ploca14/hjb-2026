import { useState } from 'react'
import { Link, Navigate, Outlet } from '@tanstack/react-router'
import { EXPLICIT } from '../features/series/views'
import { useHasPermission, useLogout, useMe } from './auth'
import { menu } from './menu'

export function Layout() {
  const { data: me, isLoading } = useMe()
  const has = useHasPermission()
  const logout = useLogout()
  const [open, setOpen] = useState(false)

  if (isLoading) return <div className="p-6 text-muted">Načítám…</div>
  if (!me) return <Navigate to="/login" replace />

  const items = menu.filter((m) => !m.permission || has(m.permission))
  const groups = [...new Set(items.map((m) => m.group))]

  return (
    <div className="flex min-h-full flex-col md:flex-row">
      <header className="sticky top-0 z-20 flex items-center justify-between border-b border-line bg-white px-4 py-3 md:hidden">
        <span className="flex items-center gap-2 font-bold">
          <span className="h-5 w-1.5 rounded bg-brand" aria-hidden />
          RT-CareFlow
        </span>
        <button className="text-sm font-bold text-action" onClick={() => setOpen(!open)} aria-expanded={open} aria-controls="side-menu">
          {open ? 'Zavřít' : 'Menu'}
        </button>
      </header>
      <aside
        id="side-menu"
        className={`${open ? 'block' : 'hidden'} w-full shrink-0 border-r border-line bg-white md:sticky md:top-0 md:flex md:h-screen md:w-56 md:flex-col`}
      >
        <div className="hidden items-center gap-2 px-4 py-4 md:flex">
          <span className="h-6 w-1.5 rounded bg-brand" aria-hidden />
          <span className="text-lg font-bold">RT-CareFlow</span>
        </div>
        <nav className="flex flex-col gap-0.5 overflow-y-auto px-2 py-2">
          {groups.map((g) => (
            <div key={g} className="mb-2">
              <div className="px-3 pb-1 text-xs font-bold uppercase tracking-wide text-muted">{g}</div>
              {items
                .filter((m) => m.group === g)
                .map((m) => (
                  <Link
                    key={m.to}
                    to={m.to}
                    activeOptions={{ exact: m.to === '/' }}
                    state={m.to === '/' ? EXPLICIT : undefined}
                    onClick={() => setOpen(false)}
                    className="block rounded-md px-3 py-2 text-sm"
                    activeProps={{ className: 'bg-action/10 font-bold text-action' }}
                    inactiveProps={{ className: 'text-ink hover:bg-canvas' }}
                  >
                    {m.label}
                  </Link>
                ))}
            </div>
          ))}
        </nav>
        <div className="mt-auto border-t border-line px-4 py-3 text-sm">
          <div className="font-bold">{me.displayName}</div>
          <div className="text-muted">{me.roleDisplayName}</div>
          <button className="mt-2 text-action hover:underline" onClick={() => logout.mutate()}>
            Odhlásit se
          </button>
        </div>
      </aside>
      <main className="min-w-0 flex-1 p-4 md:p-6">
        <Outlet />
      </main>
    </div>
  )
}
