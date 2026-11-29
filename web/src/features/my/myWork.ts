import { useMe, type Me } from '../../app/auth'
import type { Schemas } from '../../app/api'
import { appToday } from '../../lib/appToday'
import { useLookups, useSeriesList, type SeriesListItem, type WorkflowStep } from '../series/queries'

export type StepSummary = Schemas['StepSummaryDto']

export const STEP_ORDER: WorkflowStep[] = ['CtSimulation', 'DataDownload', 'Contouring', 'Planning', 'Verification', 'RecordAndVerify', 'Start']

/** Both pages read the whole active list once (≤ 500 rows, the API's page cap) and derive everything on the client. */
const ALL = { filter: 'All', pageSize: 500, sort: 'StartDate' } as const
const MINE = { filter: 'Mine', pageSize: 500, sort: 'StartDate' } as const

export const useMineList = (enabled = true) => useSeriesList(MINE, enabled)
export const useAllList = () => useSeriesList(ALL)

const DAY = 86_400_000
const toDay = (iso: string) => Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)))

/** Days from `from` to `to` (yyyy-MM-dd), negative when `to` is earlier. */
export const daysBetween = (from: string, to: string) => Math.round((toDay(to) - toDay(from)) / DAY)

/**
 * The server's „today“ (IAppClock, overridable for the demo data), read back from the list: every row with a start
 * date carries `daysToStart` computed from it. Falls back to the app's today from /me.
 */
export function serverToday(items: SeriesListItem[] | undefined): string {
  const s = items?.find((x) => x.startDate && x.daysToStart != null)
  if (s) return new Date(toDay(s.startDate!) - s.daysToStart! * DAY).toISOString().slice(0, 10)
  return appToday()
}

export type DueGroup = 'late' | 'today' | 'week' | 'later' | 'undated'

export const DUE_GROUPS: { id: DueGroup; label: string }[] = [
  { id: 'late', label: 'Po termínu' },
  { id: 'today', label: 'Termín dnes' },
  { id: 'week', label: 'Do 7 dní' },
  { id: 'later', label: 'Později' },
  { id: 'undated', label: 'Bez termínu' },
]

export type Task = {
  key: string
  series: SeriesListItem
  step: StepSummary
  /** Days until the due date; negative = late. Null without a due date. */
  dueIn: number | null
  group: DueGroup
  /** Days until the series' R&V (OVS) date while that step is still to do; negative = past. Null when done or undated. */
  rvIn: number | null
  /** The step that opens after this one, with its current assignee, if any. */
  next: StepSummary | null
}

export const nextStepOf = (s: SeriesListItem, step: WorkflowStep): StepSummary | null => {
  const after = STEP_ORDER.slice(STEP_ORDER.indexOf(step) + 1)
  for (const st of after) {
    const found = s.steps.find((x) => x.step === st && x.status !== 'NotApplicable' && x.status !== 'Done')
    if (found) return found
  }
  return null
}

const groupOf = (step: StepSummary, dueIn: number | null): DueGroup =>
  step.isLate ? 'late' : dueIn === null ? 'undated' : dueIn <= 0 ? 'today' : dueIn <= 7 ? 'week' : 'later'

/** Open steps assigned to `meId`, one per series and step, late first and then by due date. */
export function tasksOf(items: SeriesListItem[], meId: number, today: string): Task[] {
  const tasks: Task[] = []
  for (const s of items) {
    for (const step of s.steps) {
      if (step.status !== 'Open' || step.assigneeUserId !== meId) continue
      const dueIn = step.dueDate ? daysBetween(today, step.dueDate) : null
      const rv = s.steps.find((x) => x.step === 'RecordAndVerify')
      const rvIn = s.recordAndVerifyDate && rv && rv.status !== 'Done' && rv.status !== 'NotApplicable' ? daysBetween(today, s.recordAndVerifyDate) : null
      tasks.push({ key: `${s.id}:${step.step}`, series: s, step, dueIn, group: groupOf(step, dueIn), rvIn, next: nextStepOf(s, step.step) })
    }
  }
  const rank = (t: Task) => DUE_GROUPS.findIndex((g) => g.id === t.group)
  return tasks.sort((a, b) => rank(a) - rank(b) || (a.dueIn ?? 1e9) - (b.dueIn ?? 1e9) || (a.series.daysToStart ?? 1e9) - (b.series.daysToStart ?? 1e9))
}

/** Series where the user has, or had, any step: for a physician, the series they contour. */
export const patientsOf = (items: SeriesListItem[], meId: number) => items.filter((s) => s.steps.some((x) => x.assigneeUserId === meId))

/** The step the series is at now. */
export const currentStepOf = (s: SeriesListItem) => s.steps.find((x) => x.step === s.currentStep && x.status === 'Open') ?? null

/** The R&V date is already the previous working day before the start (server side), so Friday covers Monday starts. */
export const rvDueSoon = (t: Task) => t.rvIn != null && t.rvIn <= 1
/** Zakreslení (contouring date) missing: the old app highlighted these. */
export const noContouringDate = (t: Task) => !t.series.contouringDate

export const isPhysician = (me: Me | null | undefined) => me?.roleName === 'Physician'

/** Step names from the lookups, falling back to the contract's labels. */
export function useStepNames() {
  const { data } = useLookups()
  return (step: WorkflowStep) => data?.steps.find((x) => x.step === step)?.displayName ?? FALLBACK_NAMES[step]
}

const FALLBACK_NAMES: Record<WorkflowStep, string> = {
  CtSimulation: 'CT simulace',
  DataDownload: 'Stažení dat',
  Contouring: 'Konturace',
  Planning: 'Plánování',
  Verification: 'Ověření (QA)',
  RecordAndVerify: 'Zadání do R&V (OVS)',
  Start: 'Zahájení',
}

/** My open tasks, shared by the page and the menu count (same query key). */
export function useMyTasks() {
  const { data: me } = useMe()
  const q = useMineList(!!me)
  const today = serverToday(q.data?.items)
  const tasks = me && q.data ? tasksOf(q.data.items, me.id, today) : undefined
  return { ...q, tasks, today, me }
}
