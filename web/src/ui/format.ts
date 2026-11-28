/** Czech formatting helpers. Dates from the API are yyyy-MM-dd; timestamps are UTC ISO-8601. */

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
  return `${weekday} ${iso.slice(0, 4) === String(new Date().getFullYear()) ? formatDateShort(iso) : formatDate(iso)}`
}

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
