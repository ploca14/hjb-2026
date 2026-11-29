import { useMe } from '../../app/auth'
import { addDays, isWorkingDay } from '../../lib/workingDays'

export const NO_HANDOVER = 'none'

const memoKey = (userId: number | undefined, step: string) => `rt.lastHandover.${userId ?? 0}.${step}`

/**
 * Who the next step goes to when a step is finished, so confirming is one click: the person already planned for it,
 * else the person I last handed this step type to (remembered in this browser), else the only candidate.
 * Otherwise `suggested` is null: the person has to choose someone or „Nikomu“ (NO_HANDOVER) on purpose, nothing is
 * decided silently. `remember` stores the choice after a successful save.
 */
export function useHandoverDefault(next: { step: string; assigneeUserId?: number | null } | null | undefined, people: { id: number }[]) {
  const { data: me } = useMe()
  const key = next ? memoKey(me?.id, next.step) : ''
  let remembered: string | null = null
  if (key)
    try {
      remembered = localStorage.getItem(key)
    } catch {
      /* no storage: skip the memory */
    }
  const planned = next?.assigneeUserId != null && people.some((u) => u.id === next.assigneeUserId) ? String(next.assigneeUserId) : null
  const suggested: string | null =
    planned ?? (remembered && people.some((u) => String(u.id) === remembered) ? remembered : people.length === 1 ? String(people[0].id) : null)
  const remember = (value: string) => {
    if (!key) return
    try {
      if (value === NO_HANDOVER) localStorage.removeItem(key)
      else localStorage.setItem(key, value)
    } catch {
      /* private mode: the default just falls back */
    }
  }
  return { suggested, remember }
}

/** Working days from the app's today to the start date (0 = today). */
const workingDaysUntil = (today: string, start: string) => {
  let n = 0
  for (let d = today; d < start; ) {
    d = addDays(d, 1)
    if (isWorkingDay(d)) n++
  }
  return n
}

/** Working days until the series starts when that is within 3 (0 = today); otherwise null, also without a start date. */
export function startsSoonDays(s: { startDate?: string | null; daysToStart?: number | null }): number | null {
  if (!s.startDate || s.daysToStart == null || s.daysToStart < 0) return null
  const today = addDays(s.startDate, -s.daysToStart)
  const n = workingDaysUntil(today, s.startDate)
  return n > 3 ? null : n
}

export const workingDaysBetween = workingDaysUntil
