import { courseFilled, fieldRoot, newSeriesSchema, type FieldErrors, type FieldPath, type NewSeriesField, type NewSeriesValues } from './schema'

export type { FieldErrors } from './schema'

export type StepId = 'patient' | 'series' | 'course' | 'summary'

export const STEPS: { id: StepId; label: string; description: string }[] = [
  { id: 'patient', label: 'Pacient', description: 'Najděte existujícího pacienta podle příjmení nebo rodného čísla, nebo založte nového.' },
  { id: 'series', label: 'Série', description: 'Termíny kroků a datum R&V se dopočítají z těchto dat.' },
  { id: 'course', label: 'Kurz', description: 'Lokalitu vyberte na mapě těla nebo ze seznamu. Kurzy jdou přidat i později v detailu série.' },
  { id: 'summary', label: 'Souhrn', description: 'Zkontrolujte údaje. Po založení se otevře detail série.' },
]

export const stepFields: Record<StepId, NewSeriesField[]> = {
  patient: ['mode', 'patientId', 'birthNumber', 'lastName', 'firstName'],
  series: ['number', 'ctSimulationDate', 'contouringDate', 'startDate', 'note'],
  course: ['courses'],
  summary: [],
}

export const stepOf = (path: FieldPath): StepId => {
  const root = fieldRoot(path)
  return (Object.keys(stepFields) as StepId[]).find((s) => stepFields[s].includes(root)) ?? 'summary'
}

/** The steps the user goes through. The course step is always in the flow; „Přeskočit“ there creates no course. */
export const flowSteps = (): StepId[] => STEPS.map((s) => s.id)

/** First message per field from the whole-form schema, so each step can check its own fields on „Další“. */
export function validationIssues(values: NewSeriesValues): FieldErrors {
  const result = newSeriesSchema.safeParse(values)
  if (result.success) return {}
  const issues: FieldErrors = {}
  for (const issue of result.error.issues) {
    const path = issue.path.join('.') as FieldPath
    if (path && !issues[path]) issues[path] = issue.message
  }
  return issues
}

const errorPaths = (errors: FieldErrors) => (Object.keys(errors) as FieldPath[]).filter((p) => errors[p])

export const stepHasIssues = (step: StepId, errors: FieldErrors) => errorPaths(errors).some((p) => stepOf(p) === step)

/** Index of the first course with an error, or null. */
export const firstCourseWithIssue = (errors: FieldErrors): number | null => {
  const indexes = errorPaths(errors)
    .map((p) => /^courses\.(\d+)\./.exec(p)?.[1])
    .filter((n): n is string => n != null)
    .map(Number)
  return indexes.length ? Math.min(...indexes) : null
}

export const courseHasIssues = (index: number, errors: FieldErrors) => errorPaths(errors).some((p) => p.startsWith(`courses.${index}.`))

const plural = (n: number, one: string, few: string, many: string) => (n === 1 ? one : n >= 2 && n <= 4 ? few : many)

export const courseCount = (n: number) => `${n} ${plural(n, 'kurz', 'kurzy', 'kurzů')}`

/** What the user would lose, for the „discard?“ question: „pacient, 3 termíny, 2 kurzy“. */
export function draftSummary(v: NewSeriesValues): string | null {
  const parts: string[] = []
  if (v.patientId || v.birthNumber.trim() || v.lastName.trim() || v.firstName.trim()) parts.push('pacient')
  if (v.number.trim()) parts.push('číslo série')
  const dates = [v.ctSimulationDate, v.contouringDate, v.startDate].filter(Boolean).length
  if (dates) parts.push(`${dates} ${plural(dates, 'termín', 'termíny', 'termínů')}`)
  if (v.note.trim()) parts.push('poznámka')
  const courses = v.addCourse ? v.courses.filter(courseFilled).length : 0
  if (courses) parts.push(courses === 1 ? 'kurz' : courseCount(courses))
  return parts.length ? parts.join(', ') : null
}
