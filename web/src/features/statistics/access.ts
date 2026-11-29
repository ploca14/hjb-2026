// The Access statistics („Statistika přístrojů, lokalit, fyziků a lékařů“, „Plány – statistika“), computed in the
// browser from the archived series list (GET /api/series?filter=Archived; deleted series are never listed). Pure
// functions, no React.
//
// Rules (as in Access):
// - only archived series with a CT simulation date count; the simulation date decides the month/year;
// - unit = a plan = an active course, split by its technique; a series without an active course counts once as
//   „Nevyplněno“ (and „Nezadáno“ machine/site);
// - series planned by the legacy placeholder physicist „Zrušeno“ were cancelled and are left out. It is Access
//   physicist 25 (Prijmeni „Zrušeno“, no first name, pack „2. migrace do mssql/Naplneni ciselniku.txt“); the list gives
//   only names, so it is matched by name.

/** The fields of SeriesListItemDto the statistics read. */
export type SeriesForStats = {
  ctSimulationDate: string | null
  isArchived: boolean
  physicianName: string | null
  plannerName: string | null
  courses: {
    isActive: boolean
    machineId: number | null
    machineName: string | null
    siteId: number | null
    siteName: string | null
    techniqueName: string | null
  }[]
}

/** One matrix row: `counts` follow `techniques`; `unset` = „Nevyplněno“; `id` null = „Nezadáno“ or a totals row. */
export type MatrixRow = { id: string | null; label: string; counts: number[]; unset: number; total: number }

export type Scope = {
  /** The year counted; null = every year. */
  year: number | null
  /** Years with counted series, newest first. */
  years: number[]
  /** Series counted (in the year). */
  seriesCount: number
  /** Archived series without a simulation date (any year): not counted. */
  archivedWithoutSimulation: number
  /** Archived series planned by „Zrušeno“ (any year): not counted. */
  cancelled: number
}

export type By = 'Machine' | 'Site'
export type People = 'Physicists' | 'Physicians'
export type Period = 'Month' | 'Year'

export type CourseStats = { by: By; scope: Scope; techniques: string[]; rows: MatrixRow[]; total: MatrixRow }
export type PlanGroup = { key: string; year: number; month: number | null; rows: MatrixRow[]; total: MatrixRow }
export type PlanStats = { people: People; period: Period; scope: Scope; techniques: string[]; groups: PlanGroup[]; total: MatrixRow }

/** The Access report's technique columns, in its order; other techniques follow by name. */
export const FIXED_TECHNIQUES = ['3DCRT', 'IMRT', 'RA', 'SBRT', 'SRT', 'SRS', 'TBI', 'BRT', 'TSEI']
export const PLACEHOLDER_PHYSICIST = 'Zrušeno'
const UNSET = 'Nezadáno'

const collator = new Intl.Collator('cs', { sensitivity: 'base' })
const same = (a: string, b: string) => a.localeCompare(b, 'cs', { sensitivity: 'accent' }) === 0
const isPlaceholder = (name: string | null) => name != null && same(name.trim(), PLACEHOLDER_PHYSICIST)

type Plan = { machineId: number | null; machine: string | null; siteId: number | null; site: string | null; technique: string | null }
type Fact = { year: number; month: number; plans: Plan[]; planner: string | null; physician: string | null }
type Item = { id: string | null; label: string | null; technique: string | null }

/** Counted series, plus what was left out. */
export function factsOf(series: SeriesForStats[]) {
  const archived = series.filter((s) => s.isArchived)
  const facts: Fact[] = []
  for (const s of archived) {
    if (!s.ctSimulationDate || isPlaceholder(s.plannerName)) continue
    const [y, m] = s.ctSimulationDate.split('-').map(Number)
    const plans = s.courses
      .filter((c) => c.isActive)
      .map((c) => ({ machineId: c.machineId, machine: c.machineName, siteId: c.siteId, site: c.siteName, technique: c.techniqueName?.trim() || null }))
    const person = (n: string | null) => (n?.trim() && !isPlaceholder(n) ? n.trim() : null)
    facts.push({
      year: y!,
      month: m!,
      plans: plans.length ? plans : [{ machineId: null, machine: null, siteId: null, site: null, technique: null }],
      planner: person(s.plannerName),
      physician: person(s.physicianName),
    })
  }
  return {
    facts,
    withoutSimulation: archived.filter((s) => !s.ctSimulationDate).length,
    cancelled: archived.filter((s) => isPlaceholder(s.plannerName)).length,
  }
}

type Loaded = ReturnType<typeof factsOf>

function scopeOf(loaded: Loaded, year: number | null, seriesCount: number): Scope {
  return {
    year,
    years: [...new Set(loaded.facts.map((f) => f.year))].sort((a, b) => b - a),
    seriesCount,
    archivedWithoutSimulation: loaded.withoutSimulation,
    cancelled: loaded.cancelled,
  }
}

function techniqueColumns(items: Item[]) {
  const others: string[] = []
  for (const t of items.map((i) => i.technique)) {
    if (t && !FIXED_TECHNIQUES.some((f) => same(f, t)) && !others.some((o) => same(o, t))) others.push(t)
  }
  return [...FIXED_TECHNIQUES, ...others.sort(collator.compare)]
}

function count(id: string | null, label: string, items: Item[], techniques: string[]): MatrixRow {
  return {
    id,
    label,
    counts: techniques.map((t) => items.filter((i) => i.technique != null && same(i.technique, t)).length),
    unset: items.filter((i) => i.technique == null).length,
    total: items.length,
  }
}

/** One row per machine/site/person, busiest first; „Nezadáno“ last. */
function rowsOf(items: Item[], techniques: string[]) {
  const groups = new Map<string | null, Item[]>()
  for (const i of items) groups.set(i.id, [...(groups.get(i.id) ?? []), i])
  return [...groups]
    .map(([id, g]) => count(id, id === null ? UNSET : (g[0]!.label ?? UNSET), g, techniques))
    .sort((a, b) => Number(a.id === null) - Number(b.id === null) || b.total - a.total || collator.compare(a.label, b.label))
}

const totalOf = (items: Item[], techniques: string[]) => count(null, 'Celkem', items, techniques)

/** Accelerator × technique, or site × technique. `year` null = every year. */
export function courseStatistics(series: SeriesForStats[], by: By, year: number | null): CourseStats {
  const loaded = factsOf(series)
  const facts = loaded.facts.filter((f) => year === null || f.year === year)
  const items = facts.flatMap((f) =>
    f.plans.map((p): Item =>
      by === 'Machine'
        ? { id: p.machineId == null ? null : `m${p.machineId}`, label: p.machine, technique: p.technique }
        : { id: p.siteId == null ? null : `s${p.siteId}`, label: p.site, technique: p.technique },
    ),
  )
  const techniques = techniqueColumns(items)
  return { by, scope: scopeOf(loaded, year, facts.length), techniques, rows: rowsOf(items, techniques), total: totalOf(items, techniques) }
}

/**
 * „Plány – statistika“: people × technique. Month: a section per month of `year`, total = the year. Year: a section
 * per year (all years), total = everything. People are grouped by the name the list gives.
 */
export function planStatistics(series: SeriesForStats[], people: People, period: Period, year: number): PlanStats {
  const loaded = factsOf(series)
  const y = period === 'Month' ? year : null
  const facts = loaded.facts.filter((f) => y === null || f.year === y)
  const itemsOf = (f: Fact): Item[] => {
    const person = people === 'Physicists' ? f.planner : f.physician
    return f.plans.map((p) => ({ id: person, label: person, technique: p.technique }))
  }
  const all = facts.flatMap(itemsOf)
  const techniques = techniqueColumns(all)

  const sections = new Map<string, { year: number; month: number | null; facts: Fact[] }>()
  for (const f of facts) {
    const month = period === 'Month' ? f.month : null
    const key = month ? `${f.year}-${String(month).padStart(2, '0')}` : String(f.year)
    const s = sections.get(key) ?? { year: f.year, month, facts: [] }
    s.facts.push(f)
    sections.set(key, s)
  }
  const groups = [...sections]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, s]) => {
      const items = s.facts.flatMap(itemsOf)
      return { key, year: s.year, month: s.month, rows: rowsOf(items, techniques), total: totalOf(items, techniques) }
    })
  return { people, period, scope: scopeOf(loaded, y, facts.length), techniques, groups, total: totalOf(all, techniques) }
}
