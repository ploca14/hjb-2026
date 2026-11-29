/** Czech formatting helpers. Dates from the API are yyyy-MM-dd; timestamps are UTC ISO-8601. */

import { appToday } from '../lib/appToday'

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return ''
  const [y, m, d] = iso.slice(0, 10).split('-')
  return `${Number(d)}. ${Number(m)}. ${y}`
}

/** Short form for dense tables: 15.9. */
export function formatDateShort(iso: string | null | undefined): string {
  if (!iso) return ''
  const [, m, d] = iso.slice(0, 10).split('-')
  return `${Number(d)}. ${Number(m)}.`
}

const WEEKDAY_SHORT = ['ne', 'po', 'út', 'st', 'čt', 'pá', 'so']

/** With the weekday, the year only when it isn't this year: „út 1. 12.“, „po 4. 1. 2027“. */
export function formatWeekdayDate(iso: string | null | undefined): string {
  if (!iso) return ''
  const weekday = WEEKDAY_SHORT[new Date(`${iso.slice(0, 10)}T00:00:00Z`).getUTCDay()]
  return `${weekday} ${iso.slice(0, 4) === appToday().slice(0, 4) ? formatDateShort(iso) : formatDate(iso)}`
}

/** The page-header date with the weekday spelled out, for the app's today (an ISO date): „Pátek 11. 9. 2026“. */
export function formatLongDate(iso: string): string {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number)
  const s = new Intl.DateTimeFormat('cs-CZ', { weekday: 'long', day: 'numeric', month: 'numeric', year: 'numeric' }).format(new Date(y!, m! - 1, d!))
  return s.charAt(0).toUpperCase() + s.slice(1)
}

/** RČ as people write it: 740826/7827. The API sends the digits only. */
export function formatBirthNumber(rc: string | null | undefined): string {
  if (!rc) return ''
  const digits = rc.replace(/[\s/]/g, '')
  return digits.length > 6 ? `${digits.slice(0, 6)}/${digits.slice(6)}` : rc
}

/** Text for a client-side search: lower case, RČ without its slash, so „740826/7827“ finds 7408267827. */
export const searchText = (s: string) => s.toLocaleLowerCase('cs').replace(/\//g, '').trim()

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return ''
  const d = new Date(iso)
  return `${d.getDate()}. ${d.getMonth() + 1}. ${d.getFullYear()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

/** "dnes", "zítra", "za 3 dny", "za 5 dní", "před 2 dny". */
export function relativeDays(n: number | null | undefined): string {
  if (n === null || n === undefined) return ''
  if (n === 0) return 'dnes'
  if (n === 1) return 'zítra'
  if (n === -1) return 'včera'
  if (n > 0) return `za ${n} ${n < 5 ? 'dny' : 'dní'}`
  return `před ${-n} dny`
}

export const roleLabel: Record<string, string> = {
  Physician: 'Lékař',
  MedicalPhysicist: 'Radiologický fyzik',
  Admin: 'Administrátor',
}

/** „1 aktivní série“, „3 aktivní série“, „94 aktivních sérií“. */
export const activeSeries = (n: number) => `${n} ${n >= 1 && n <= 4 ? 'aktivní série' : 'aktivních sérií'}`

/**
 * The surname from a staff display name. The API sends „Příjmení Jméno“ (User.DisplayName), so everything but the
 * last word; a single word is the surname itself. A two-word first name would leave its first word here.
 */
export function surname(displayName: string) {
  const words = displayName.trim().split(/\s+/)
  return words.length > 1 ? words.slice(0, -1).join(' ') : (words[0] ?? '')
}
