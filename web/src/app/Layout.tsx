import { useState } from 'react'
import { Navigate, NavLink, Outlet } from 'react-router'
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

  return (
    <div className="flex min-h-full flex-col md:flex-row">
      <header className="flex items-center justify-between border-b border-line bg-white px-4 py-3 md:hidden">
        <span className="font-bold">RT-CareFlow</span>
        <button className="text-sm font-bold text-action" onClick={() => setOpen(!open)} aria-expanded={open}>
          Menu
        </button>
      </header>
      <aside
        className={`${open ? 'block' : 'hidden'} w-full shrink-0 border-r border-line bg-white md:flex md:w-60 md:flex-col`}
      >
        <div className="hidden items-center gap-2 px-4 py-4 md:flex">
          <span className="h-6 w-1.5 rounded bg-brand" aria-hidden />
          <span className="text-lg font-bold">RT-CareFlow</span>
        </div>
        <nav className="flex flex-col gap-0.5 px-2 py-2">
          {items.map((m) => (
            <NavLink
              key={m.to}
              to={m.to}
              end={m.to === '/'}
              onClick={() => setOpen(false)}
              className={({ isActive }) =>
                `rounded-md px-3 py-2 text-sm ${isActive ? 'bg-action/10 font-bold text-action' : 'text-ink hover:bg-canvas'}`
              }
            >
              {m.label}
            </NavLink>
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
