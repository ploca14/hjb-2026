import { keepPreviousData, useQueries } from '@tanstack/react-query'
import { useState } from 'react'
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

/**
 * The assignment's names (Dashboard.docx, „Provoz ozařovacích přístrojů“), in its order; Provozní doba is ours, sixth.
 * They win over the API's display names, so the page says exactly what the assignment says.
 */
export const METRIC_ORDER = ['treatedPatients', 'newSetups', 'paediatric', 'stereotactic', 'interrupted', 'operatingHours']
export const METRIC_LONG: Record<string, string> = {
  treatedPatients: 'Počet ozařovaných pacientů',
  newSetups: 'Počet nových nastavení',
  paediatric: 'Počet dětských pacientů',
  stereotactic: 'Počet stereotaktických pacientů',
  interrupted: 'Počet přerušených pacientů',
  operatingHours: 'Provozní doba přístroje',
}
export const metricLong = (m: Metric) => METRIC_LONG[m.code] ?? m.displayName
const metricRank = (m: Metric) => (METRIC_ORDER.includes(m.code) ? METRIC_ORDER.indexOf(m.code) : METRIC_ORDER.length)
export const sortMetrics = (ms: Metric[]) => [...ms].sort((a, b) => metricRank(a) - metricRank(b))

/** Short chip labels; the long names stay in hints and tooltips. */
export const METRIC_SHORT: Record<string, string> = {
  treatedPatients: 'Ozařovaní pacienti',
  operatingHours: 'Provozní doba',
  interrupted: 'Přerušení',
  stereotactic: 'Stereotaxe',
  paediatric: 'Děti',
  newSetups: 'Nová nastavení',
}

/** Czech plural: 1 → one, 2–4 → few, 0, 5+ and decimals → many. */
export const plural = (v: number, [one, few, many]: [string, string, string]) =>
  !Number.isInteger(v) ? many : v === 1 ? one : v >= 2 && v <= 4 ? few : many

/** What the number counts, declined for the headline („214 ozařovaných pacientů“, „6 dětských pacientů“). */
const METRIC_NOUN: Record<string, [string, string, string]> = {
  treatedPatients: ['ozařovaný pacient', 'ozařovaní pacienti', 'ozařovaných pacientů'],
  newSetups: ['nové nastavení', 'nová nastavení', 'nových nastavení'],
  paediatric: ['dětský pacient', 'dětští pacienti', 'dětských pacientů'],
  stereotactic: ['stereotaktický pacient', 'stereotaktičtí pacienti', 'stereotaktických pacientů'],
  interrupted: ['přerušený pacient', 'přerušení pacienti', 'přerušených pacientů'],
}

/** „214 ozařovaných pacientů“, „56 h provozu“; an unknown metric falls back to its unit. */
export const metricCount = (m: Metric, v: number) =>
  m.code === 'operatingHours' ? `${num(v)} h provozu` : `${num(v)} ${METRIC_NOUN[m.code] ? plural(v, METRIC_NOUN[m.code]) : m.unit}`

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

/** Operating time of a machine on a day: first treatment start → last treatment end („7:00–18:53“), else the duration. */
export type OperatingTime = { hours: number; start?: string; end?: string }

// „07:00:00“ → „7:00“
const shortTime = (v: string | null | undefined) => {
  const m = v ? /^(\d{1,2}):(\d{2})/.exec(v) : null
  return m ? `${Number(m[1])}:${m[2]}` : undefined
}

export const operatingTime = (cell: Cell | undefined): OperatingTime | undefined =>
  cell ? { hours: cell.operatingHours, start: shortTime(cell.firstStart), end: shortTime(cell.lastEnd) } : undefined

export const formatOperating = (t: OperatingTime) => (t.start && t.end ? `${t.start}–${t.end}` : `${num(t.hours)} h`)

/**
 * Patients still to irradiate that day (Open / In Progress appointments). Undefined when the API predates the field
 * (an older backend build), so callers can tell „none left“ from „not known“.
 */
export const remainingOf = (cell: Cell | undefined): number | undefined =>
  typeof cell?.remainingPatients === 'number' ? cell.remainingPatients : undefined

/** Patients already irradiated that day (Completed appointments); 0 when the API predates the field. */
export const completedOf = (cell: Cell | undefined): number => (typeof cell?.completedPatients === 'number' ? cell.completedPatients : 0)

/** The API sends odzářeno / zbývá for every machine that ran: the day can be drawn as „Průběh ozařování“. */
export const hasProgress = (machines: string[], day: DayData) => {
  const cells = machines.map((m) => day.cells.get(m)).filter((c): c is Cell => isActive(c))
  return cells.length > 0 && cells.every((c) => remainingOf(c) != null && typeof c.completedPatients === 'number')
}

/**
 * „Průběh ozařování“ needs the patient count and the API's odzářeno / zbývá split. An older backend without those
 * fields, or another indicator, gets the plain bars.
 */
export const showsProgress = (machines: string[], day: DayData, metric: Metric) =>
  metric.code === 'treatedPatients' && !day.empty && hasProgress(machines, day)

/** Day totals of the split, for the card's subtitle. */
export function progressTotals(machines: string[], day: DayData) {
  const cells = machines.map((m) => day.cells.get(m)).filter(isActive)
  const done = cells.reduce((a, c) => a + completedOf(c), 0)
  const rest = cells.reduce((a, c) => a + (remainingOf(c) ?? 0), 0)
  return { done, rest, total: done + rest }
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
 * The API answers a centre day ± 2 calendar days. The page needs the selected week, the three before it (trend) and
 * the next week's first days (+1/+2 working days after a Thursday or Friday), so it asks for seven windows anchored
 * on Mondays: stepping inside a week hits the cache, and only crossing into a new week fetches.
 */
export function useMachineRange(selected: string | undefined) {
  const base = $api.useQuery('get', '/api/dashboard/machines', { params: { query: {} } })
  const anchor = selected ?? base.data?.date
  const start = anchor ? addDays(mondayOf(anchor), -7 * (TREND_WEEKS - 1)) : undefined
  const span = (TREND_WEEKS + 1) * 7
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

  // Stepping into another week swaps the seven windows; until they are all back, keep showing the last complete
  // range (dimmed as stale) instead of falling back to the skeleton, so the toolbar and the cards never jump.
  // (State set during render, keyed on the fetched windows, so it updates once per new data and never loops.)
  const key = ready ? `${start}|${windows.map((w) => w.dataUpdatedAt).join(',')}` : ''
  const [held, setHeld] = useState<{ key: string; range: Range } | undefined>(undefined)
  if (range && held?.key !== key) setHeld({ key, range })
  const shown = range ?? held?.range
  return { range: shown, anchor, error, loading: !shown && !error, fetching: fetching || (!range && !!shown) }
}

/** The trend's days: four weeks ending with the selected day's Sunday (the fetched range runs a week further). */
export const trendDays = (range: Range, selected: string) => {
  const last = addDays(mondayOf(selected), 6)
  return range.days.filter((d) => d.day <= last)
}

export type WindowDay = DayData & { offset: number }

/**
 * The assignment's „Datum −2 … Datum +2“: the selected day in the middle and two working days on each side.
 * Weekends are skipped for the neighbours (the selected day itself may be a weekend); a neighbour outside the
 * fetched range or without activity comes back `empty` and shows „Bez dat“.
 */
export function workdayWindow(range: Range, selected: string): WindowDay[] {
  const byDay = new Map(range.days.map((d) => [d.day, d]))
  const at = (day: string, offset: number): WindowDay => ({ ...(byDay.get(day) ?? { day, cells: new Map(), empty: true }), offset })
  const step = (from: string, dir: 1 | -1) => {
    let d = addDays(from, dir)
    while (isWeekend(d)) d = addDays(d, dir)
    return d
  }
  const before1 = step(selected, -1)
  const after1 = step(selected, 1)
  return [at(step(before1, -1), -2), at(before1, -1), at(selected, 0), at(after1, 1), at(step(after1, 1), 2)]
}

/** „−2 dny“, „−1 den“, „vybraný den“, „+1 den“, „+2 dny“ (working days, relative to the selected day). */
export const offsetCaption = (offset: number) =>
  offset === 0 ? 'vybraný den' : `${offset > 0 ? '+' : '−'}${Math.abs(offset)} ${Math.abs(offset) === 1 ? 'den' : 'dny'}`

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
