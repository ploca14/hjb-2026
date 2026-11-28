import type { ReactNode } from 'react'
import { Link } from '@tanstack/react-router'
import { Button } from '../components/ui/Button'
import { useHasPermission } from './auth'

function Notice({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="max-w-xl rounded-lg border border-line bg-surface p-6 shadow-card">
      <h1 className="m-0 text-h2 font-semibold text-ink">{title}</h1>
      <div className="mt-2 text-body text-ink-2">{children}</div>
    </div>
  )
}

export function RequirePermission({ permission, children }: { permission: string; children: ReactNode }) {
  const has = useHasPermission()
  if (!has(permission))
    return (
      <Notice title="Nemáte oprávnění">
        Tato stránka vyžaduje oprávnění <code className="rounded-sm bg-subtle px-1 text-small">{permission}</code>. Požádejte
        administrátora o úpravu role.
      </Notice>
    )
  return <>{children}</>
}

export function NotFoundPage() {
  return (
    <Notice title="Stránka nenalezena">
      <p className="m-0 mb-4 text-muted">Odkaz je neplatný nebo stránka už neexistuje.</p>
      <Button variant="secondary" render={<Link to="/" />}>
        Zpět na přehled sérií
      </Button>
    </Notice>
  )
}
