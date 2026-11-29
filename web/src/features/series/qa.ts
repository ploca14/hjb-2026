import type { Schemas } from '../../app/api'

type Course = Pick<Schemas['CourseDto'], 'techniqueId' | 'techniqueName' | 'requiresVerification' | 'isActive' | 'isVerified'>
type StepLike = { shortCode?: string; step?: Schemas['WorkflowStep']; status: Schemas['StepStatus'] }

/**
 * Whether Ověření (QA) is needed, one answer for the lists, the stepper and the detail:
 * - `required`: the techniques of the series ask for it;
 * - `not-required`: the server marked every QA step „nevztahuje se“ (technique does not need it);
 * - `unknown`: a course has no technique, so nobody can tell (the server leaves QA open); never worded as „nevyžaduje“;
 * - `done` / `none`: QA is finished, or the series has no QA step.
 */
export type QaState = {
  kind: 'required' | 'not-required' | 'unknown' | 'done' | 'none'
  /** Active courses without a technique (codes are not in the list DTO, so the count). */
  missingTechnique: number
  /** The techniques the active courses use, for „Technika 3DCRT QA nevyžaduje“. */
  techniques: string[]
}

/** `steps` are the series' steps (list summary or detail), `courses` its courses. */
export function qaStateOf(steps: StepLike[], courses: Course[]): QaState {
  const active = courses.filter((c) => c.isActive)
  const missing = active.filter((c) => c.techniqueId == null && !c.isVerified).length
  const techniques = [...new Set(active.map((c) => c.techniqueName).filter((n): n is string => !!n))]
  const qa = steps.filter((x) => x.step === 'Verification' || x.shortCode === 'O')
  const base = { missingTechnique: missing, techniques }
  if (qa.length === 0) return { kind: 'none', ...base }
  if (qa.every((x) => x.status === 'NotApplicable')) return { kind: 'not-required', ...base }
  if (qa.every((x) => x.status === 'Done' || x.status === 'NotApplicable')) return { kind: 'done', ...base }
  return { kind: missing > 0 ? 'unknown' : 'required', ...base }
}

/** The tooltip / sr text of the QA cell for the two states that need words; null otherwise. */
export function qaHint(qa: QaState): string | null {
  if (qa.kind === 'not-required') return qa.techniques.length ? `Technika ${qa.techniques.join(', ')} QA nevyžaduje` : 'QA se u této série nevyžaduje'
  if (qa.kind === 'unknown') return 'QA nelze určit, doplňte techniku'
  return null
}

/** Props for `<StepStrip>`: the O cell's mark and its words, from the series' steps and courses. */
export function qaStripProps(steps: StepLike[], courses: Course[]): { qa: 'not-required' | 'unknown' | null; qaHint: string | null } {
  const state = qaStateOf(steps, courses)
  return { qa: state.kind === 'not-required' || state.kind === 'unknown' ? state.kind : null, qaHint: qaHint(state) }
}
