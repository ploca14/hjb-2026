import { $api, type Schemas } from '../../app/api'
import { useHasPermission } from '../../app/auth'
import { P } from '../../app/permissions'
import { formatDateShort } from '../../ui/format'
import { dayShort, num } from './data'

export type Forecast = Schemas['MachineForecastDto']
export type ForecastCell = Schemas['MachineForecastCellDto']
export type ForecastGroup = Schemas['MachineGroupDto']
export type MachineSetup = Schemas['MachineSetupDto']
export type Suggestion = Schemas['MachineSuggestionDto']
export type SuggestionItem = Schemas['MachineSuggestionItemDto']

/** Working days the dashboard's outlook shows. */
export const FORECAST_DAYS = 15

/** „88 %“ */
export const pct = (v: number | null | undefined) => (v == null ? '–' : `${Math.round(v * 100)} %`)

/** Utilisation at or above this is drawn as a warning (the shift is full). */
export const FULL = 1
/** At or above this the machine is close to full. */
export const BUSY = 0.9

/**
 * One colour per group of equivalent machines, by the group's index from the API (groups with data first, the same in
 * the forecast and the suggestion). Only MOÚ tokens that don't mean a state: green / yellow / pink stay for room,
 * busy and full. More groups than colours fall back to grey; the group's name is always shown next to the colour.
 */
export const GROUP_COLORS = ['var(--color-info)', 'var(--color-brand)', 'var(--color-sky)', 'var(--color-ink)']
export const groupColor = (index: number | null | undefined) =>
  index != null && index >= 0 && index < GROUP_COLORS.length ? GROUP_COLORS[index] : 'var(--color-line-strong)'

/** Patient categories (from activities or the course's technique), as the page names them. */
export const CATEGORY_LABEL: Record<string, string> = {
  Standard: 'standardní',
  Stereotactic: 'stereotaxe',
  Paediatric: 'děti',
  NonStandard: 'nestandardní frakcionace',
  Tbi: 'TBI',
}

/** „7:00–19:30“ from „07:00:00“ / „19:30:00“. */
export const shiftText = (m: MachineSetup) => {
  const t = (v: string | null | undefined) => (v ? `${Number(v.slice(0, 2))}:${v.slice(3, 5)}` : undefined)
  return m.shiftStart && m.shiftEnd ? `${t(m.shiftStart)}–${t(m.shiftEnd)}` : 'bez směny'
}

export function useForecast() {
  return $api.useQuery('get', '/api/dashboard/machines/forecast', { params: { query: { days: FORECAST_DAYS } } })
}

/**
 * Expected load per machine over a new course's days, for the „Přístroj“ select. Asks only when the user may read the
 * dashboard; otherwise the select stays as it was. A start date wins over the CT date; with neither the server starts
 * at its „as of“ day + the usual lead. The technique sets the course length (stereotaxe is short).
 */
export function useMachineSuggestion({
  startDate,
  ctSimulationDate,
  techniqueId,
}: {
  startDate?: string | null
  ctSimulationDate?: string | null
  techniqueId?: string | null
}) {
  const can = useHasPermission()(P.dashboardRead)
  const query = {
    ...(startDate ? { startDate } : {}),
    ...(!startDate && ctSimulationDate ? { ctSimulationDate } : {}),
    ...(techniqueId ? { techniqueId: Number(techniqueId) } : {}),
  }
  return $api.useQuery('get', '/api/dashboard/machines/suggestion', { params: { query } }, { enabled: can, staleTime: 60_000 })
}

/** „74 % · doporučeno“ next to a machine in the select; nothing for a machine without data. */
export function machineDetail(item: SuggestionItem | undefined) {
  if (!item || item.averageUtilisation == null) return undefined
  const parts = [pct(item.averageUtilisation)]
  if (item.isRecommended) parts.push('doporučeno')
  if (item.isChallengingStart) parts.push('náročný den')
  return parts.join(' · ')
}

/** Active machines for a „Přístroj“ select, each with its expected load when the suggestion is known. */
export function machineOptions(machines: { id: number; name: string; isActive: boolean }[] | undefined, s: Suggestion | undefined) {
  const byId = new Map(s?.items.map((i) => [i.machineId, i]))
  return (machines ?? [])
    .filter((m) => m.isActive)
    .map((m) => {
      const item = byId.get(m.id)
      return { value: String(m.id), label: m.name, detail: machineDetail(item), swatch: item ? groupColor(item.groupIndex) : undefined }
    })
}

/**
 * One or two sentences under the select: which days the numbers cover, the best machine in the chosen machine's
 * group (or in each group before a machine is chosen), and a warning when the start day is over the new-patient limit.
 */
export function suggestionNote(s: Suggestion | undefined, selectedId?: string | null) {
  if (!s) return undefined
  const from =
    s.startDateSource === 'Given'
      ? `od zahájení ${formatDateShort(s.startDate)}`
      : s.startDateSource === 'FromCtSimulation'
        ? `od odhadovaného zahájení ${formatDateShort(s.startDate)} (CT + obvyklý odstup)`
        : `od ${formatDateShort(s.startDate)}`
  const selected = selectedId ? s.items.find((i) => String(i.machineId) === selectedId) : undefined
  const head = `${selected ? `Skupina ${selected.group}. ` : ''}Odhad vytížení ${from} na ${s.courseDays} pracovních dní (${CATEGORY_LABEL[s.category] ?? s.category}).`
  const best = s.items.filter((i) => i.isRecommended && (!selected || i.group === selected.group))
  const bestText = best.length
    ? ` Nejvíc místa: ${best.map((b) => `${b.name} (${pct(b.averageUtilisation)}${selected ? '' : `, skupina ${b.group}`})`).join(', ')}.`
    : ''
  const hard =
    selected?.isChallengingStart && selected.newPatientsOnStart != null
      ? ` V den zahájení by měl ${selected.name} ${num(selected.newPatientsOnStart)} nových pacientů (zvládne ${selected.newPatientLimit}).${
          selected.earliestCalmStart && selected.earliestCalmStart !== s.startDate ? ` Klidnější den: ${dayShort(selected.earliestCalmStart)}` : ''
        }`
      : ''
  return head + bestText + hard
}
