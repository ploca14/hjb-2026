import { api, unwrap } from '../../../app/api'
import { uiAgent } from '../agent'
import { loadVocabulary } from './live-dictation'

// What the dictation clean-up knows besides the words: what the person is looking at (the page, read from the same
// UI SDK snapshot the assistant acts on, plus the open series from the API) and who exists at all (patients, series
// codes, staff, steps). Read-only through the generated client; loaded once and cached like loadVocabulary.

export type Directory = { patients: string[]; series: string[]; people: string[]; steps: string[] }

let directory: Promise<Directory> | null = null

/** Every patient display name and series code, staff and steps. One load per session; a failure is retried next time. */
export function loadDirectory(): Promise<Directory> {
  directory ??= Promise.all([
    api.GET('/api/series', { params: { query: { pageSize: 500 } } }).then(({ data }) => data?.items ?? []),
    api.GET('/api/patients').then(({ data }) => data ?? []),
    loadVocabulary(),
  ])
    .then(([series, patients, v]) => ({
      patients: [...new Set([...series, ...patients].map((p) => `${p.lastName} ${p.firstName}`))],
      series: [...new Set(series.map((s) => s.code))],
      people: v.people,
      steps: v.steps,
    }))
    .catch(() => {
      directory = null
      return { patients: [], series: [], people: [], steps: [] }
    })
  return directory
}

const STATUS: Record<string, string> = { Pending: 'čeká', Open: 'otevřený', Done: 'hotovo', NotApplicable: 'neplatí' }
const date = (d: string | null) => (d ? `${Number(d.slice(8, 10))}. ${Number(d.slice(5, 7))}.` : null)

/** The open series in one line or two: patient, courses, and each step with its state and who has it. */
async function seriesOnPage(id: number): Promise<string> {
  const s = await unwrap(api.GET('/api/series/{id}', { params: { path: { id } } }))
  const courses = s.courses.map((c) => [c.code, c.siteName, c.techniqueName, c.machineName].filter(Boolean).join(' '))
  const steps = s.steps.map((t) => {
    const who = t.status === 'Done' ? t.completedByName : t.assigneeName
    return [`${t.displayName}${t.courseCode ? ` (${t.courseCode})` : ''}: ${STATUS[t.status] ?? t.status}`, who, date(t.dueDate)]
      .filter(Boolean)
      .join(', ')
  })
  return [
    `Otevřená série ${s.code}, pacient ${s.patient.lastName} ${s.patient.firstName}; zahájení ${date(s.startDate) ?? 'nezadáno'}`,
    courses.length ? `Kurzy: ${courses.join('; ')}` : '',
    `Kroky: ${steps.join('; ')}`,
  ]
    .filter(Boolean)
    .join('\n')
}

const seriesCache = new Map<number, { at: number; text: Promise<string> }>()

function cachedSeries(id: number): Promise<string> {
  const hit = seriesCache.get(id)
  if (hit && Date.now() - hit.at < 20_000) return hit.text
  const text = seriesOnPage(id).catch(() => '')
  seriesCache.set(id, { at: Date.now(), text })
  return text
}

const SKIP = new Set(['tooltip', 'toast', 'toaster', 'toast-region', 'button', 'icon-button', 'link'])

/** What the page shows, compact: field labels with their values, and the rows of tables and lists. */
function onScreen(max: number): string {
  const lines: string[] = []
  let length = 0
  for (const e of uiAgent.snapshot()) {
    if (!e.label || e.offPage || SKIP.has(e.component) || /^(Nápověda|Vysvětlivka)\b/.test(e.label)) continue
    const value = typeof e.value === 'string' || typeof e.value === 'number' ? String(e.value) : ''
    const picked = value && e.items?.find((i) => i.value === value)?.label
    const rows = !picked && e.items?.length ? `: ${e.items.slice(0, 30).map((i) => i.label.replace(/\s+/g, ' ').slice(0, 60)).join(' | ')}` : ''
    const line = `${e.label.replace(/\s+/g, ' ').slice(0, 60)}${picked ? ` = ${picked}` : value && value.length < 60 ? ` = ${value}` : ''}${rows}`
    if (length + line.length > max) break
    lines.push(line)
    length += line.length + 2
  }
  return lines.join('; ')
}

/** Starts loading what the clean-up will need, so it is ready when dictation stops. */
export function prepareDictationContext() {
  void loadDirectory()
  const id = Number(/^\/series\/(\d+)/.exec(window.location.pathname)?.[1])
  if (id) void cachedSeries(id)
}

/** The page the person is on, a few KB at most: route, the open series and what the controls show. */
export async function pageContext(): Promise<string> {
  const id = Number(/^\/series\/(\d+)/.exec(window.location.pathname)?.[1])
  const series = id ? await cachedSeries(id) : ''
  let screen = ''
  try {
    screen = onScreen(1800)
  } catch {
    // No snapshot (no UI SDK components yet): the route and the series are enough.
  }
  return [`Stránka: ${window.location.pathname}`, series, screen && `Na obrazovce: ${screen}`].filter(Boolean).join('\n')
}
