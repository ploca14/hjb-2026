import type { Schemas } from '../../app/api'
import { Badge } from '../../ui/Badge'


export function OutboxStatusBadge({ status }: { status: Schemas['OutboxStatus'] }) {
  const map: Record<Schemas['OutboxStatus'], [string, 'ok' | 'warn' | 'muted' | 'info']> = {
    Sent: ['Odesláno', 'ok'],
    Pending: ['Čeká', 'info'],
    Failed: ['Chyba – opakuje se', 'warn'],
    Dead: ['Neodesláno', 'warn'],
  }
  const [label, tone] = map[status]
  return <Badge tone={tone}>{label}</Badge>
}
