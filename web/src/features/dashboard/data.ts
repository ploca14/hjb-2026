import { keepPreviousData, useQueries } from '@tanstack/react-query'
import { $api, type Schemas } from '../../app/api'
import { formatDateShort } from '../../ui/format'

export type Dashboard = Schemas['MachineDashboardDto']
export type Cell = Schemas['MachineDayCellDto']
export type Metric = Schemas['DashboardMetricDto']

/**
 * What each indicator counts (MachineDashboardCalculator): per machine and day from ARIA PatientActivity, cancelled
 * appointments left out. Keyed by the API's metric code; an unknown code shows just its unit.
 */
export const METRIC_HINTS: Record<string, string> = {
  treatedPatients: 'Různí pacienti s ozařovací aktivitou (nový start, denní frakce, boost, SBRT/STX, TBI…) na přístroji ten den. Jednotka: pacienti.',
  operatingHours: 'Od začátku první do konce poslední ozařovací aktivity dne. Jednotka: hodiny.',
  interrupted: 'Pacienti s přerušenou léčbou (aktivita „Patient On Break“) ten den. Jednotka: pacienti.',
  stereotactic: 'Pacienti se stereotaktickým ozařováním (SBRT, STX, STX hlava). Jednotka: pacienti.',
  paediatric: 'Dětští pacienti (aktivita RT děti). Jednotka: pacienti.',
  newSetups: 'Pacienti s prvním ozářením kurzu (New Start, New Start CT), tedy nové nastavení na přístroji. Jednotka: pacienti.',
}

/** Short chip labels; the API's display names („Počet ozařovaných pacientů“) stay in hints and tooltips. */
export const METRIC_SHORT: Record<string, string> = {
  treatedPatients: 'Ozařovaní pacienti',
  operatingHours: 'Provozní doba',
  interrupted: 'Přerušení',
  stereotactic: 'Stereotaxe',
  paediatric: 'Děti',
  newSetups: 'Nová nastavení',
}

/** Unit as printed after a number („52 pac.“, „12,5 h“). */
export const unitShort = (m: Metric) => (m.unit === 'pacientů' ? 'pac.' : m.unit)

export const WEEKDAY_SHORT = ['ne', 'po', 'út', 'st', 'čt', 'pá', 'so']
export const WEEKDAY_LONG = ['neděle', 'pondělí', 'úterý', 'středa', 'čtvrtek', 'pátek', 'sobota']

const toDate = (iso: string) => new Date(iso + 'T00:00:00Z')
export const weekdayOf = (iso: string) => toDate(iso).getUTCDay()
export const isWeekend = (iso: string) => weekdayOf(iso) === 0 || weekdayOf(iso) === 6
export const addDays = (iso: string, n: number) => {
  const d = toDate(iso)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}
/** Monday of the ISO week that holds `iso`. */
export const mondayOf = (iso: string) => addDays(iso, -((weekdayOf(iso) + 6) % 7))
/** „pá 4. 12.“ */
export const dayShort = (iso: string) => `${WEEKDAY_SHORT[weekdayOf(iso)]} ${formatDateShort(iso)}`
/** „Pátek 4. 12.“ */
export const dayLong = (iso: string) => {
  const w = WEEKDAY_LONG[weekdayOf(iso)]
  return `${w.charAt(0).toUpperCase()}${w.slice(1)} ${formatDateShort(iso)}`
}

export const num = (v: number) => v.toLocaleString('cs-CZ', { maximumFractionDigits: 1 })
export const signed = (v: number) => (v > 0 ? `+${num(v)}` : v < 0 ? `−${num(-v)}` : '0')

export const valueOf = (cell: Cell | undefined, code: string): number => {
  if (!cell) return 0
  const v = (cell as unknown as Record<string, unknown>)[code]
  return typeof v === 'number' ? v : 0
}

/** A machine ran that day: at least one irradiation activity. Metric zeros (no children treated) are real zeros. */
export const isActive = (cell: Cell | undefined) => !!cell && (cell.treatedPatients > 0 || cell.operatingHours > 0)

/** Weeks of history the trend shows, ending with the selected day's week. */
export const TREND_WEEKS = 4

export type DayData = {
  day: string
  /** No machine ran: a weekend, a holiday or a day ARIA has no activities for yet. */
  empty: boolean
  cells: Map<string, Cell>
}

export type Range = { machines: string[]; metrics: Metric[]; days: DayData[]; latest: string }

/**
 * The API answers a centre day ± 2. The page needs the selected week plus the three before it, so it asks for six
 * windows anchored on Mondays: stepping inside a week hits the cache, and only crossing into a new week fetches.
 */
export function useMachineRange(selected: string | undefined) {
  const base = $api.useQuery('get', '/api/dashboard/machines', { params: { query: {} } })
  const anchor = selected ?? base.data?.date
  const start = anchor ? addDays(mondayOf(anchor), -7 * (TREND_WEEKS - 1)) : undefined
  const span = TREND_WEEKS * 7
  const centres = start ? Array.from({ length: Math.ceil(span / 5) }, (_, i) => addDays(start, 2 + i * 5)) : []

  const windows = useQueries({
    queries: centres.map((date) => ({
      ...$api.queryOptions('get', '/api/dashboard/machines', { params: { query: { date } } }),
      placeholderData: keepPreviousData,
    })),
  })

  const error = base.error ?? windows.find((w) => w.error)?.error ?? null
  const ready = !!base.data && windows.length > 0 && windows.every((w) => w.data)
  const fetching = base.isFetching || windows.some((w) => w.isFetching || w.isPlaceholderData)

  let range: Range | undefined
  if (ready && start && base.data) {
    const byDay = new Map<string, Map<string, Cell>>()
    for (const w of windows) for (const c of w.data!.cells) {
      if (!byDay.has(c.day)) byDay.set(c.day, new Map())
      byDay.get(c.day)!.set(c.machine, c)
    }
    const days: DayData[] = Array.from({ length: span }, (_, i) => {
      const day = addDays(start, i)
      const cells = byDay.get(day) ?? new Map<string, Cell>()
      return { day, cells, empty: ![...cells.values()].some(isActive) }
    })
    range = { machines: base.data.machines, metrics: base.data.metrics, days, latest: base.data.date }
  }

  return { range, anchor, error, loading: !range && !error, fetching }
}

/** Sum of a metric over the machines that ran that day. */
export const dayTotal = (d: DayData, code: string) => {
  let t = 0
  for (const c of d.cells.values()) if (isActive(c)) t += valueOf(c, code)
  return t
}

export const activeCount = (d: DayData) => [...d.cells.values()].filter(isActive).length

/** Round axis maximum and its ticks (0 / 20 / 40 / 60). */
export function niceScale(max: number, count = 4) {
  if (!(max > 0)) return { max: 1, ticks: [0, 1] }
  const raw = max / count
  const pow = 10 ** Math.floor(Math.log10(raw))
  const step = ([1, 2, 2.5, 5, 10].find((s) => s * pow >= raw) ?? 10) * pow
  const top = Math.ceil(max / step) * step
  const ticks: number[] = []
  for (let v = 0; v <= top + step / 2; v += step) ticks.push(Math.round(v * 100) / 100)
  return { max: top, ticks }
}
