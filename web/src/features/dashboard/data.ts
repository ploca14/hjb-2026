import { useQueries } from '@tanstack/react-query'
import { useState } from 'react'
import { $api, type Schemas } from '../../app/api'
import type { LegendEntry } from '../../components/charts/ChartTooltip'
import { appToday } from '../../lib/appToday'
import { formatDateShort } from '../../ui/format'

export type Dashboard = Schemas['MachineDashboardDto']
export type Cell = Schemas['MachineDayCellDto']
export type Metric = Schemas['DashboardMetricDto']

/**
 * The assignment's five indicators (Dashboard.docx), in its order. They are the tabs; the operating time is not a tab,
 * it is the second line of every table cell. An unknown code from the API is appended after them.
 */
export const INDICATOR_ORDER = ['treatedPatients', 'newSetups', 'paediatric', 'stereotactic', 'interrupted']
const NOT_A_TAB = new Set(['operatingHours'])

/** The assignment's names, used in the table's „?“ hint and accessible names. */
export const METRIC_LONG: Record<string, string> = {
  treatedPatients: 'Počet ozařovaných pacientů',
  newSetups: 'Počet nových nastavení',
  paediatric: 'Počet dětských pacientů',
  stereotactic: 'Počet stereotaktických pacientů',
  interrupted: 'Počet přerušených pacientů',
}
export const metricLong = (m: Metric) => METRIC_LONG[m.code] ?? m.displayName

/** The tab label: the assignment's name without „Počet“, so five fit in one row. */
export const METRIC_TAB: Record<string, string> = {
  treatedPatients: 'Ozařovaní pacienti',
  newSetups: 'Nová nastavení',
  paediatric: 'Dětští pacienti',
  stereotactic: 'Stereotaktičtí pacienti',
  interrupted: 'Přerušení pacienti',
}
export const metricTab = (m: Metric) => METRIC_TAB[m.code] ?? m.displayName

/** What each indicator counts (MachineDashboardCalculator), for the „?“ next to the table title. */
export const METRIC_HINTS: Record<string, string> = {
  treatedPatients: 'různí pacienti s ozařovací aktivitou (nový start, denní frakce, boost, SBRT/STX, TBI…) na přístroji ten den.',
  newSetups: 'pacienti s prvním ozářením kurzu (New Start, New Start CT), tedy nové nastavení na přístroji.',
  paediatric: 'dětští pacienti (aktivita RT děti).',
  stereotactic: 'pacienti se stereotaktickým ozařováním (SBRT, STX, STX hlava).',
  interrupted: 'pacienti s přerušenou léčbou (aktivita „Patient On Break“) ten den.',
}

const rank = (m: Metric) => (INDICATOR_ORDER.includes(m.code) ? INDICATOR_ORDER.indexOf(m.code) : INDICATOR_ORDER.length)
/** The API's metrics that are tabs, in the assignment's order. */
export const indicatorsOf = (ms: Metric[]) => ms.filter((m) => !NOT_A_TAB.has(m.code)).sort((a, b) => rank(a) - rank(b))

export const WEEKDAY_SHORT = ['ne', 'po', 'út', 'st', 'čt', 'pá', 'so']
const WEEKDAY_LONG = ['neděle', 'pondělí', 'úterý', 'středa', 'čtvrtek', 'pátek', 'sobota']
/** After „proti“: „proti čtvrtku“. */
export const WEEKDAY_DATIVE = ['neděli', 'pondělí', 'úterý', 'středě', 'čtvrtku', 'pátku', 'sobotě']

const DAY_MS = 86_400_000
const toDate = (iso: string) => new Date(iso + 'T00:00:00Z')
export const weekdayOf = (iso: string) => toDate(iso).getUTCDay()
export const isWeekend = (iso: string) => weekdayOf(iso) === 0 || weekdayOf(iso) === 6
export const addDays = (iso: string, n: number) => {
  const d = toDate(iso)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}
/** The next (dir 1) or previous (dir −1) Monday–Friday. Holidays are working days here: the data shows them as „–“. */
export const stepWorkday = (from: string, dir: 1 | -1) => {
  let d = addDays(from, dir)
  while (isWeekend(d)) d = addDays(d, dir)
  return d
}
/** A picked day: today as it is (the person asked for it, even on a weekend), another weekend day → the Friday before. */
export function dashboardDay(selected: string | null | undefined, today = appToday()) {
  if (!selected || selected === today) return today
  return isWeekend(selected) ? stepWorkday(selected, -1) : selected
}
/**
 * The day the page opens on: the day the data has. The server answers with today when ARIA has rows near today and
 * otherwise with the last day it has rows for, so `dataDay` (the response's `date`) is that day. A weekend never
 * wins: it becomes the Friday before, where the data is.
 */
export const defaultDay = (dataDay: string) => (isWeekend(dataDay) ? stepWorkday(dataDay, -1) : dataDay)
/** The app's today (the server's clock, `App:Today`), not the browser's. */
export const todayIso = appToday
/** „pá 4. 12. 2026“ */
export const dayFull = (iso: string) => `${dayShort(iso)} ${iso.slice(0, 4)}`
const daysBetween = (from: string, to: string) => Math.round((toDate(to).getTime() - toDate(from).getTime()) / DAY_MS)
/** „pá 4. 12.“ */
export const dayShort = (iso: string) => `${WEEKDAY_SHORT[weekdayOf(iso)]} ${formatDateShort(iso)}`
/** „Pátek 4. 12.“ */
export const dayLong = (iso: string) => {
  const w = WEEKDAY_LONG[weekdayOf(iso)]
  return `${w.charAt(0).toUpperCase()}${w.slice(1)} ${formatDateShort(iso)}`
}

export const num = (v: number) => v.toLocaleString('cs-CZ', { maximumFractionDigits: 1 })
export const signed = (v: number) => (v > 0 ? `+${num(v)}` : v < 0 ? `−${num(-v)}` : '±0')

export const valueOf = (cell: Cell | undefined, code: string): number => {
  if (!cell) return 0
  const v = (cell as unknown as Record<string, unknown>)[code]
  return typeof v === 'number' ? v : 0
}

// „07:00:00“ → „7:00“
const shortTime = (v: string | null | undefined) => {
  const m = v ? /^(\d{1,2}):(\d{2})/.exec(v) : null
  return m ? `${Number(m[1])}:${m[2]}` : undefined
}

/**
 * Operating time of a machine on a day: first treatment start → last treatment end („7:00–18:53“). An older backend
 * without `firstStart` / `lastEnd` gives only the duration („12,8 h“).
 */
export const formatOperating = (cell: Cell) => {
  const start = shortTime(cell.firstStart)
  const end = shortTime(cell.lastEnd)
  return start && end ? `${start} – ${end}` : `${num(cell.operatingHours)} h`
}

/** The API sends the time range (newer backend) for at least one machine that ran in these days. */
export const hasTimeRange = (days: DayData[]) => days.some((d) => [...d.cells.values()].some((c) => isActive(c) && shortTime(c.firstStart) != null))

/** Patients already irradiated that day (Completed) and those still to go (Open / In Progress). */
export const completedOf = (cell: Cell | undefined) => cell?.completedPatients ?? 0
export const remainingOf = (cell: Cell | undefined) => cell?.remainingPatients ?? 0

/** A machine ran that day: at least one irradiation activity. Metric zeros (no children treated) are real zeros. */
export const isActive = (cell: Cell | undefined) => !!cell && (cell.treatedPatients > 0 || cell.operatingHours > 0)

export type DayData = {
  day: string
  /** No machine ran: a weekend, a holiday or a day ARIA has no activities for yet. */
  empty: boolean
  cells: Map<string, Cell>
}

export type Range = { machines: string[]; metrics: Metric[]; days: Map<string, DayData>; /** The day the data is from (the response's `date`). */ latest: string }

/** Any fixed Monday: the API's 5-day windows are laid on one grid from it, so neighbouring days share cached windows. */
const GRID_ORIGIN = '2024-01-01'
/** Two working days either side of any day stay within four calendar days of it. */
const REACH = 4

/**
 * The API answers a centre day ± 2 calendar days. The page needs the selected day ± 2 working days (at most ± 4
 * calendar days), so it asks for the two or three grid-aligned windows that cover them: stepping a day mostly hits
 * the cache. Until all of them are back it keeps the last complete range (the page dims it), so nothing jumps.
 */
export function useMachineRange(selected: string | undefined, today: string) {
  const base = $api.useQuery('get', '/api/dashboard/machines', { params: { query: {} } })
  const anchor = selected ? dashboardDay(selected, today) : base.data ? defaultDay(base.data.date) : undefined
  const centres: string[] = []
  if (anchor) {
    const first = Math.floor(daysBetween(GRID_ORIGIN, addDays(anchor, -REACH)) / 5)
    const last = Math.floor(daysBetween(GRID_ORIGIN, addDays(anchor, REACH)) / 5)
    for (let k = first; k <= last; k++) centres.push(addDays(GRID_ORIGIN, k * 5 + 2))
  }

  const windows = useQueries({
    queries: centres.map((date) => $api.queryOptions('get', '/api/dashboard/machines', { params: { query: { date } } })),
  })

  const error = base.error ?? windows.find((w) => w.error)?.error ?? null
  const ready = !!base.data && windows.length > 0 && windows.every((w) => w.data)

  let range: Range | undefined
  if (ready && base.data && anchor) {
    const days = new Map<string, DayData>()
    const from = addDays(anchor, -REACH)
    for (let i = 0; i <= 2 * REACH; i++) {
      const day = addDays(from, i)
      days.set(day, { day, cells: new Map(), empty: true })
    }
    for (const w of windows)
      for (const c of w.data!.cells) {
        const d = days.get(c.day)
        if (!d) continue
        d.cells.set(c.machine, c)
        if (isActive(c)) d.empty = false
      }
    range = { machines: base.data.machines, metrics: base.data.metrics, days, latest: base.data.date }
  }

  // State set during render, keyed on the fetched windows, so it updates once per new data and never loops.
  const key = ready ? `${anchor}|${windows.map((w) => w.dataUpdatedAt).join(',')}` : ''
  const [held, setHeld] = useState<{ key: string; anchor: string; range: Range } | undefined>(undefined)
  if (range && anchor && held?.key !== key) setHeld({ key, anchor, range })
  const shown = range && anchor ? { range, anchor } : held
  return {
    range: shown?.range,
    /** The day the shown range is centred on: the requested day, or the previous one while the new day loads. */
    shownDay: shown?.anchor,
    /** The requested day (URL), else the day the data is from; undefined until the first answer. */
    anchor,
    error,
    loading: !shown && !error,
    stale: !range && !!shown,
  }
}

export type WindowDay = DayData & { offset: number }

/**
 * The assignment's „Datum −2 … Datum +2“: the selected day in the middle and two working days on each side.
 * Weekends are skipped for the neighbours (the selected day itself may be a weekend).
 */
export function workdayWindow(range: Range, selected: string): WindowDay[] {
  const at = (day: string, offset: number): WindowDay => ({ ...(range.days.get(day) ?? { day, cells: new Map(), empty: true }), offset })
  const before1 = stepWorkday(selected, -1)
  const after1 = stepWorkday(selected, 1)
  return [at(stepWorkday(before1, -1), -2), at(before1, -1), at(selected, 0), at(after1, 1), at(stepWorkday(after1, 1), 2)]
}


/** Sum of a metric over the machines that ran that day. */
export const dayTotal = (d: DayData, code: string) => {
  let t = 0
  for (const c of d.cells.values()) if (isActive(c)) t += valueOf(c, code)
  return t
}

/** Round axis maximum and its ticks (0 / 10 / … / 60 with count 6). */
export function niceScale(max: number, count = 3) {
  if (!(max > 0)) return { max: 1, ticks: [0, 1] }
  const raw = max / count
  const pow = 10 ** Math.floor(Math.log10(raw))
  const step = ([1, 2, 2.5, 5, 10].find((s) => s * pow >= raw) ?? 10) * pow
  const top = Math.ceil(max / step) * step
  const ticks: number[] = []
  for (let v = 0; v <= top + step / 2; v += step) ticks.push(Math.round(v * 100) / 100)
  return { max: top, ticks }
}

/**
 * Odzářeno in MOÚ blue, zbývá in MOÚ orange: the Word's pair. Checked with the dataviz validator against white
 * (CVD ΔE 24, both ≥ 3:1). Orange is not a warning here, it is the open part of the day's plan.
 */
export const DONE = 'var(--color-info)'
export const REST = 'var(--color-brand)'

export const PROGRESS_LEGEND: LegendEntry[] = [
  { kind: 'square', color: DONE, label: 'Odzářeno pacientů' },
  { kind: 'square', color: REST, label: 'Zbývá pacientů' },
]
