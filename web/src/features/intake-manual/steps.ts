import { newSeriesSchema, type NewSeriesField, type NewSeriesValues } from './schema'

export type StepId = 'patient' | 'series' | 'course' | 'summary'

export type FieldErrors = Partial<Record<NewSeriesField, string>>

export const STEPS: { id: StepId; label: string; description: string }[] = [
  { id: 'patient', label: 'Pacient', description: 'Najděte existujícího pacienta podle příjmení nebo rodného čísla, nebo založte nového.' },
  { id: 'series', label: 'Série', description: 'Termíny kroků a datum R&V se dopočítají z těchto dat.' },
  { id: 'course', label: 'Kurz', description: 'Lokalitu vyberte na mapě těla nebo ze seznamu. Kurz jde přidat i později v detailu série.' },
  { id: 'summary', label: 'Souhrn', description: 'Zkontrolujte údaje. Po založení se otevře detail série.' },
]

export const stepFields: Record<StepId, NewSeriesField[]> = {
  patient: ['mode', 'patientId', 'birthNumber', 'lastName', 'firstName'],
  series: ['number', 'ctSimulationDate', 'contouringDate', 'startDate', 'note', 'addCourse'],
  course: ['siteId', 'techniqueId', 'machineId', 'courseNote'],
  summary: [],
}

export const stepOf = (field: NewSeriesField): StepId =>
  (Object.keys(stepFields) as StepId[]).find((s) => stepFields[s].includes(field)) ?? 'summary'

/** The steps the user goes through: the course step only when „Založit i první kurz“ is ticked. */
export const flowSteps = (addCourse: boolean): StepId[] => STEPS.map((s) => s.id).filter((id) => id !== 'course' || addCourse)

/** First message per field from the whole-form schema, so each step can check its own fields on „Další“. */
export function validationIssues(values: NewSeriesValues): FieldErrors {
  const result = newSeriesSchema.safeParse(values)
  if (result.success) return {}
  const issues: FieldErrors = {}
  for (const issue of result.error.issues) {
    const field = issue.path[0] as NewSeriesField | undefined
    if (field && !issues[field]) issues[field] = issue.message
  }
  return issues
}

export const stepHasIssues = (step: StepId, errors: FieldErrors) => stepFields[step].some((f) => errors[f])

const plural = (n: number, one: string, few: string, many: string) => (n === 1 ? one : n >= 2 && n <= 4 ? few : many)

/** What the user would lose, for the „discard?“ question: „pacient, 3 termíny, kurz“. */
export function draftSummary(v: NewSeriesValues): string | null {
  const parts: string[] = []
  if (v.patientId || v.birthNumber.trim() || v.lastName.trim() || v.firstName.trim()) parts.push('pacient')
  if (v.number.trim()) parts.push('číslo série')
  const dates = [v.ctSimulationDate, v.contouringDate, v.startDate].filter(Boolean).length
  if (dates) parts.push(`${dates} ${plural(dates, 'termín', 'termíny', 'termínů')}`)
  if (v.note.trim()) parts.push('poznámka')
  if (v.addCourse && (v.siteId || v.techniqueId || v.machineId || v.courseNote.trim())) parts.push('kurz')
  return parts.length ? parts.join(', ') : null
}
