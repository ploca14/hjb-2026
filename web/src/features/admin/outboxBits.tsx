import type { Schemas } from '../../app/api'
import { Pill } from '../../components/ui/Pill'
import { DEAD_HINT, outboxStatusLabel } from './outbox'

export function OutboxStatusBadge({ status }: { status: Schemas['OutboxStatus'] }) {
  const [label, tone] = outboxStatusLabel[status]
  return (
    <Pill tone={tone} hint={status === 'Dead' ? DEAD_HINT : undefined}>
      {label}
    </Pill>
  )
}
