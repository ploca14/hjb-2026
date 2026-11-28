import { Card } from '../ui/Card'
import { useMe } from './auth'

/** Phase-0 placeholder; lane C replaces it with Přehled sérií. */
export function HomePage() {
  const { data: me } = useMe()
  return (
    <div>
      <h1 className="mb-4 text-2xl font-bold">Hello, {me?.displayName}</h1>
      <Card>
        <p className="text-muted">RT-CareFlow v1 – kostra aplikace. Role: {me?.roleDisplayName}</p>
        <p className="mt-2 text-sm text-muted">Oprávnění: {me?.permissions.join(', ')}</p>
      </Card>
    </div>
  )
}

export function PlaceholderPage({ title }: { title: string }) {
  return (
    <div>
      <h1 className="mb-4 text-2xl font-bold">{title}</h1>
      <Card>
        <p className="text-muted">Připravujeme.</p>
      </Card>
    </div>
  )
}
