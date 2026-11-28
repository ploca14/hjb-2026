import type { Schemas } from '../../app/api'
import type { PillTone } from '../../components/ui/Pill'

export const channelLabel: Record<Schemas['OutboxChannel'], string> = { AriaApi: 'ARIA REST', AriaBatchFile: 'ARIA soubor', Email: 'E-mail' }

/** Short explanations of the less obvious states and channels (tooltips on chips and badges). */
export const DEAD_HINT = 'Po opakovaných pokusech se zprávu nepodařilo doručit; vyžaduje ruční kontrolu.'
export const BATCH_FILE_HINT = 'Dávkový soubor pro ARIA (záloha, když REST nejde).'

export const outboxStatusLabel: Record<Schemas['OutboxStatus'], [string, PillTone]> = {
  Sent: ['Odesláno', 'ok'],
  Pending: ['Čeká', 'info'],
  Failed: ['Chyba – opakuje se', 'warn'],
  Dead: ['Neodesláno', 'warn'],
}
