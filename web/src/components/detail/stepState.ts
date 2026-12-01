import type { Schemas } from '../../app/api'

type StepLike = Pick<Schemas['StepDto'], 'status' | 'isLate'>

export type StepState = 'done' | 'current' | 'late' | 'pending' | 'na'

export const stepState = (s: StepLike): StepState =>
  s.status === 'NotApplicable' ? 'na' : s.status === 'Done' ? 'done' : s.status === 'Open' ? (s.isLate ? 'late' : 'current') : 'pending'

/** The step done, in plain words with the right gender: the completion button says it, and so does the toast after it. */
export const stepDoneText: Record<Schemas['WorkflowStep'], string> = {
  CtSimulation: 'CT simulace je hotová',
  DataDownload: 'Data jsou stažená',
  Contouring: 'Konturace je hotová',
  Planning: 'Plán je hotový',
  Verification: 'Ověření je hotové',
  RecordAndVerify: 'Zadáno do R&V',
  Start: 'Léčba zahájena',
}

export const stepStateLabel: Record<StepState, string> = {
  done: 'Hotovo',
  current: 'Aktuální',
  late: 'Po termínu',
  pending: 'Čeká',
  na: 'Neuplatní se',
}

/** Code chip fill, same language as the StepStrip cells: current orange, late purple, done green tint. */
export const chipLook: Record<StepState, string> = {
  done: 'bg-ok-bg text-ink',
  current: 'bg-brand font-semibold text-on-strong',
  late: 'bg-warn font-semibold text-on-strong',
  pending: 'bg-surface text-ink ring-1 ring-inset ring-line-strong',
  na: 'bg-surface text-muted ring-1 ring-inset ring-line',
}

/** Course-scoped steps carry their course: "Ověření (QA) C1.2". */
export const stepLabel = (st: Pick<Schemas['StepDto'], 'displayName' | 'courseCode'>) =>
  st.courseCode ? `${st.displayName} ${st.courseCode}` : st.displayName
