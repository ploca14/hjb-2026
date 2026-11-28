import type { Schemas } from '../../app/api'
import type { PillTone } from '../../components/ui/Pill'

export const channelLabel: Record<Schemas['OutboxChannel'], string> = { AriaApi: 'ARIA REST', AriaBatchFile: 'ARIA soubor', Email: 'E-mail' }

export const outboxStatusLabel: Record<Schemas['OutboxStatus'], [string, PillTone]> = {
  Sent: ['Odesláno', 'ok'],
  Pending: ['Čeká', 'info'],
  Failed: ['Chyba – opakuje se', 'warn'],
  Dead: ['Neodesláno', 'warn'],
}
