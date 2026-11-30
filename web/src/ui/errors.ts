import { ApiError } from '../app/api'

/** „Jaroslava Svobodová, 14:13“ for a 409 ConcurrencyConflict (`changedBy` is already „Jméno Příjmení“); null when the server sent neither. */
export function lastChangeText(error: ApiError): string | null {
  const at = error.changedAt ? new Date(error.changedAt) : null
  const time = at && !Number.isNaN(at.getTime()) ? at.toLocaleTimeString('cs-CZ', { hour: '2-digit', minute: '2-digit' }) : null
  return [error.changedBy, time].filter(Boolean).join(', ') || null
}

/** One sentence for a toast: „Záznam mezitím upravil někdo jiný. Poslední změna: Jaroslava Svobodová, 14:13.“ */
export function conflictText(error: ApiError): string {
  const last = lastChangeText(error)
  return `Záznam mezitím upravil někdo jiný.${last ? ` Poslední změna: ${last}.` : ''}`
}

/** For the „Přesto uložit“ confirm sentence: „poslední změnu (Jaroslava Svobodová)“. */
export function overwrittenChange(error: ApiError): string {
  return `poslední změnu${error.changedBy ? ` (${error.changedBy})` : ''}`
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
