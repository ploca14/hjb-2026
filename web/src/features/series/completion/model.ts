import type { Schemas } from '../../../app/api'
import { addWorkingDays } from '../../../lib/workingDays'
import { workingDaysBetween } from '../handover'
import type { SeriesDetail } from '../queries'

export type Step = Schemas['StepDto']

/**
 * The step that opens after `st` is completed and gets a hand-over: the next pending step with a role.
 * `skipQa`: the technique picked in the panel needs no QA, so Ověření is passed over and Zadání do R&V is next.
 */
export const nextStepOf = (s: SeriesDetail, st: Step, skipQa = false): Step | undefined =>
  s.steps.find((x) => x.order > st.order && x.status === 'Pending' && x.responsibleRole && !(skipQa && x.step === 'Verification'))

type Course = Schemas['CourseDto']

/**
 * What QA will be once the techniques are as picked: `unknown` courses still have none (QA stays open and can't be
 * told), `skip` when every active course has a technique and none of them needs QA (the server then marks it
 * „nevztahuje se“ as soon as the technique is saved).
 */
export function qaOutlook(
  s: SeriesDetail,
  techniques: Schemas['TechniqueLookupDto'][] | undefined,
  chosen: Record<number, number | null>,
): { unknown: Course[]; skip: boolean; names: string[] } {
  const active = s.courses.filter((c) => c.isActive)
  const technique = (c: Course) => techniques?.find((t) => t.id === (chosen[c.id] ?? c.techniqueId))
  const unknown = active.filter((c) => !technique(c))
  const needsQa = active.some((c) => technique(c)?.requiresVerification)
  const names = [...new Set(active.map((c) => technique(c)?.name).filter((n): n is string => !!n))]
  return { unknown, skip: active.length > 0 && unknown.length === 0 && !needsQa, names }
}

/** Planning days the techniques of the series' active courses ask for (the longest one), as the server counts them. */
export function planningDays(s: SeriesDetail, techniques: Schemas['TechniqueLookupDto'][] | undefined): number {
  const days = s.courses.filter((c) => c.isActive).map((c) => techniques?.find((t) => t.id === c.techniqueId)?.planningDays ?? 0)
  return Math.max(0, ...days)
}

/** Planning's due date once Konturace is dated `date`: date + planning days, capped by the R&V date (WorkflowService.PlanningDue). */
export function planningDue(s: SeriesDetail, techniques: Schemas['TechniqueLookupDto'][] | undefined, date: string | null): string | null {
  if (!date) return s.recordAndVerifyDate
  const due = addWorkingDays(date, planningDays(s, techniques))
  return s.recordAndVerifyDate && s.recordAndVerifyDate < due ? s.recordAndVerifyDate : due
}

/** W-TIGHT: the planning days would end after the R&V date, so the due date is capped and the plan is late by design. */
export function planningTightness(
  s: SeriesDetail,
  techniques: Schemas['TechniqueLookupDto'][] | undefined,
  date: string | null,
): { needed: number; left: number } | null {
  const needed = planningDays(s, techniques)
  const rv = s.recordAndVerifyDate
  if (!date || !rv || needed === 0 || addWorkingDays(date, needed) <= rv) return null
  return { needed, left: date < rv ? workingDaysBetween(date, rv) : 0 }
}

/** W-DATE: why a Zakreslení date can't be saved, or null. Blocks the save. */
export function contouringDateError(s: SeriesDetail, date: string | null, today: string): string | null {
  if (!date) return 'Zadejte datum zakreslení.'
  if (date > today) return 'Zakreslení nemůže být v budoucnu.'
  if (s.ctSimulationDate && date < s.ctSimulationDate) return 'Zakreslení nemůže být před CT simulací.'
  return null
}

/** Czech count word: 1 den, 2–4 dny, 5+ dní. */
export const czDays = (n: number) => `${n} ${n === 1 ? 'den' : n >= 2 && n <= 4 ? 'dny' : 'dní'}`
export const czWorkDays = (n: number) => `${n} ${n === 1 ? 'pracovní den' : n >= 2 && n <= 4 ? 'pracovní dny' : 'pracovních dnů'}`

/** „Zahájení je dnes / je zítra / za 3 dny“. */
export const startWhen = (daysToStart: number) => (daysToStart <= 0 ? 'je dnes' : daysToStart === 1 ? 'je zítra' : `za ${czDays(daysToStart)}`)
