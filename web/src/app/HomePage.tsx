import type { ReactNode } from 'react'
import { Link, Navigate, useLocation } from 'react-router'
import { viewPath } from '../features/series/views'
import { Card } from '../ui/Card'
import { useHasPermission, useMe } from './auth'

export function RequirePermission({ permission, children }: { permission: string; children: ReactNode }) {
  const has = useHasPermission()
  if (!has(permission))
    return (
      <Card>
        <h1 className="mb-1 text-xl font-bold">Nemáte oprávnění</h1>
        <p className="text-sm text-muted">
          Tato stránka vyžaduje oprávnění <code>{permission}</code>. Požádejte administrátora o úpravu role.
        </p>
      </Card>
    )
  return <>{children}</>
}

export function NotFoundPage() {
  return (
    <Card>
      <h1 className="mb-1 text-xl font-bold">Stránka nenalezena</h1>
      <Link to="/" className="text-sm text-action hover:underline">
        Zpět na přehled sérií
      </Link>
    </Card>
  )
}

/** Landing on "/" (after login or a fresh load) opens the user's preferred view; explicit visits to Přehled don't. */
export function PreferredView({ children }: { children: ReactNode }) {
  const { data: me } = useMe()
  const location = useLocation()
  const target = viewPath(me?.preferredView)
  const explicit = (location.state as { explicit?: boolean } | null)?.explicit
  if (!explicit && target !== '/') return <Navigate to={target + location.search} replace />
  return <>{children}</>
}
