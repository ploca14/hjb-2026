import { ApiError } from '../app/api'

export function errorText(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 501) return 'Tato funkce na serveru zatím není hotová (501).'
    if (error.status === 401) return 'Přihlášení vypršelo, přihlaste se znovu.'
    if (error.status === 403) return error.detail ?? 'Nemáte oprávnění k této akci.'
    return error.detail ?? error.message
  }
  // fetch() rejects with a bare TypeError („Failed to fetch“) when the server can't be reached.
  if (error instanceof TypeError) return 'Server neodpovídá, zkontrolujte připojení.'
  return error instanceof Error ? error.message : 'Neznámá chyba'
}
