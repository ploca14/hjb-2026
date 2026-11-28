import { api, unwrap } from '../../app/api'
import { formatDate } from '../../ui/format'
import { uiAgent } from './agent'

// Changing a series' dates (CT simulace, zakreslení, zahájení) through the „Upravit termíny“ dialog: the app's own
// „today“ for resolving „na pátek“ / „zítra“, and the approval card that names every date that changes.

const DAY = 86_400_000
const WEEKDAY = ['neděle', 'pondělí', 'úterý', 'středa', 'čtvrtek', 'pátek', 'sobota']
const WEEKDAY_SHORT = ['ne', 'po', 'út', 'st', 'čt', 'pá', 'so']

const toDay = (iso: string) => Date.parse(`${iso.slice(0, 10)}T00:00:00Z`)
const isoOf = (ms: number) => new Date(ms).toISOString().slice(0, 10)
const weekday = (iso: string) => new Date(toDay(iso)).getUTCDay()

let today: Promise<string> | null = null

/**
 * The server's „today“ (App:Today, the demo data's own date), read back from the list the same way „Moje práce“
 * does: a row with a start date carries daysToStart computed from it. Falls back to the browser's date.
 */
export function appToday(): Promise<string> {
  today ??= unwrap(api.GET('/api/series', { params: { query: { pageSize: 50 } } }))
    .then((res) => {
      const s = res.items.find((x) => x.startDate && x.daysToStart != null)
      if (s) return isoOf(toDay(s.startDate!) - s.daysToStart! * DAY)
      throw new Error('no dated series')
    })
    .catch(() => {
      today = null
      const d = new Date()
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    })
  return today
}

/** For the per-message context: today with its weekday, and the next two weeks, so „na pátek“ is a lookup, not arithmetic. */
export async function todayContext(): Promise<string> {
  const t = await appToday()
  const next = Array.from({ length: 14 }, (_, i) => isoOf(toDay(t) + (i + 1) * DAY))
    .map((d) => `${WEEKDAY_SHORT[weekday(d)]} ${formatDate(d)}`)
    .join(', ')
  return `Dnes v aplikaci: ${WEEKDAY[weekday(t)]} ${formatDate(t)} (${t}); další dny: ${next}`
}

const FIELDS = [
  { label: 'CT simulace', name: 'CT simulace', key: 'ctSimulationDate' },
  { label: 'Zakreslení', name: 'zakreslení', key: 'contouringDate' },
  { label: 'Zahájení', name: 'zahájení', key: 'startDate' },
] as const

const shown = (iso: string | null | undefined) => (iso ? formatDate(iso) : 'bez data')

/**
 * The card for „Uložit data“: patient, series, and every date that changes, old → new, the new one with its weekday
 * („Nagy Vlastimil C1 · zahájení 15. 9. 2026 → 18. 9. 2026 (pátek)“). Null when the press isn't that save.
 */
export async function datesConfirm(form: HTMLFormElement | null, buttonText: string) {
  if (!form || !/^Uložit data$/.test(buttonText.trim())) return null
  const id = Number(/^\/series\/(\d+)/.exec(window.location.pathname)?.[1])
  if (!id) return null
  const s = await unwrap(api.GET('/api/series/{id}', { params: { path: { id } } })).catch(() => null)
  if (!s) return null
  const page = uiAgent.snapshot() as { label?: string; component?: string; value?: unknown }[]
  const valueOf = (label: string) => {
    const v = page.find((e) => e.component === 'date-input' && e.label === label)?.value
    return typeof v === 'string' && v ? v : null
  }
  const next: Record<string, string | null> = {}
  const changes: string[] = []
  for (const f of FIELDS) {
    const after = valueOf(f.label)
    const before = s[f.key] ?? null
    next[f.key] = after
    if (after !== before) changes.push(`${f.name} ${shown(before)} → ${shown(after)}${after ? ` (${WEEKDAY[weekday(after)]})` : ''}`)
  }
  const note = page.find((e) => e.component === 'textarea' && e.label === 'Poznámka')?.value
  if (typeof note === 'string' && note.trim() !== (s.note ?? '').trim()) changes.push(`poznámka „${note.trim()}“`)

  // App rules the dialog doesn't enforce, said on the card so the person decides knowingly.
  const warnings: string[] = []
  const { ctSimulationDate: ct, contouringDate: contour, startDate: start } = next
  if (start && contour && start < contour) warnings.push('zahájení je dřív než zakreslení')
  if (start && ct && start < ct) warnings.push('zahájení je dřív než CT simulace')
  if (contour && ct && contour < ct) warnings.push('zakreslení je dřív než CT simulace')
  for (const f of FIELDS) {
    const v = next[f.key]
    if (v && v !== s[f.key] && [0, 6].includes(weekday(v))) warnings.push(`${f.name} vychází na víkend`)
  }

  const rv = next.startDate !== s.startDate ? ' · datum R&V (OVS) se přepočítá (pracovní den před zahájením)' : ''
  return {
    title: `Změnit data série ${s.code}`,
    detail:
      `${s.patient.lastName} ${s.patient.firstName} ${s.code} · ${changes.join(' · ') || 'beze změny'}${rv}` +
      (warnings.length ? ` · Pozor: ${warnings.join(', ')}` : ''),
  }
}
