import { ApiError } from '../app/api'

/** „Mezitím to změnil Novák Jan v 14:32.“ for a 409 ConcurrencyConflict; the name and time are left out when the server had none. */
export function conflictText(error: ApiError): string {
  const at = error.changedAt ? new Date(error.changedAt) : null
  const time = at && !Number.isNaN(at.getTime()) ? at.toLocaleTimeString('cs-CZ', { hour: '2-digit', minute: '2-digit' }) : null
  return `Mezitím to ${error.changedBy ? `změnil ${error.changedBy}` : 'někdo změnil'}${time ? ` v ${time}` : ''}.`
}

export function errorText(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.isConflict) return conflictText(error)
    if (error.status === 501) return 'Tato funkce na serveru zatím není hotová (501).'
    if (error.status === 401) return 'Přihlášení vypršelo, přihlaste se znovu.'
    if (error.status === 403) return error.detail ?? 'Nemáte oprávnění k této akci.'
    return error.detail ?? error.message
  }
  // fetch() rejects with a bare TypeError („Failed to fetch“) when the server can't be reached.
  if (error instanceof TypeError) return 'Server neodpovídá, zkontrolujte připojení.'
  return error instanceof Error ? error.message : 'Neznámá chyba'
}
