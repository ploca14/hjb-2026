import { z } from 'zod'
import { lastWorkingDay } from '../../lib/workingDays'
import { checkBirthNumber } from './birthNumber'

export type PatientMode = 'existing' | 'new'

const courseSchema = z.object({
  /** Stable id of the row in the form (accordion item, React key). Not sent to the API. */
  key: z.string(),
  siteId: z.string().nullable(),
  techniqueId: z.string().nullable(),
  machineId: z.string().nullable(),
  note: z.string(),
})

export const newSeriesSchema = z
  .object({
    mode: z.enum(['existing', 'new']),
    patientId: z.string().nullable(),
    birthNumber: z.string(),
    lastName: z.string(),
    firstName: z.string(),
    number: z.string(),
    ctSimulationDate: z.string().nullable(),
    contouringDate: z.string().nullable(),
    startDate: z.string().nullable(),
    note: z.string(),
    addCourse: z.boolean(),
    courses: z.array(courseSchema),
  })
  .superRefine((v, ctx) => {
    const issue = (path: keyof typeof v, message: string) => ctx.addIssue({ code: 'custom', path: [path], message })

    if (v.mode === 'existing') {
      if (!v.patientId) issue('patientId', 'Vyberte pacienta, nebo založte nového.')
    } else {
      if (!v.birthNumber.trim()) issue('birthNumber', 'Zadejte rodné číslo.')
      else {
        const rc = checkBirthNumber(v.birthNumber)
        if (!rc.ok) issue('birthNumber', rc.message)
      }
      if (!v.lastName.trim()) issue('lastName', 'Zadejte příjmení.')
      if (!v.firstName.trim()) issue('firstName', 'Zadejte jméno.')
    }

    const number = v.number.trim()
    if (number && (!/^\d+$/.test(number) || Number(number) < 1 || Number(number) > 999))
      issue('number', 'Číslo série je celé číslo od 1 do 999.')

    if (v.ctSimulationDate && v.contouringDate && v.contouringDate < v.ctSimulationDate)
      issue('contouringDate', 'Konturace nemůže být před CT simulací.')
    const startFloor = v.contouringDate ?? v.ctSimulationDate
    if (v.startDate && startFloor && v.startDate < startFloor)
      issue('startDate', v.contouringDate ? 'Zahájení nemůže být před konturací.' : 'Zahájení nemůže být před CT simulací.')

    if (v.addCourse)
      v.courses.forEach((c, i) => {
        if (!c.siteId && !c.techniqueId && !c.machineId)
          ctx.addIssue({
            code: 'custom',
            path: ['courses', i, 'siteId'],
            message:
              v.courses.length > 1
                ? 'Vyplňte aspoň lokalitu, techniku nebo přístroj, nebo kurz odeberte.'
                : 'Vyplňte aspoň lokalitu, techniku nebo přístroj, nebo kurz nezakládejte.',
          })
      })
  })

export type NewSeriesValues = z.input<typeof newSeriesSchema>
export type NewSeriesField = keyof NewSeriesValues
export type CourseValues = NewSeriesValues['courses'][number]
export type CourseField = Exclude<keyof CourseValues, 'key'>

/** A field of the form as errors address it: `lastName`, or `courses.1.siteId` for a field of the second course. */
export type FieldPath = Exclude<NewSeriesField, 'courses'> | `courses.${number}.${CourseField}`

export type FieldErrors = Partial<Record<FieldPath, string>>

export const coursePath = (index: number, field: CourseField): FieldPath => `courses.${index}.${field}`

/** The top-level form field of a path: `courses` for `courses.1.siteId`. */
export const fieldRoot = (path: FieldPath) => path.split('.')[0] as NewSeriesField

let lastCourseKey = 0
export const newCourse = (): CourseValues => ({ key: `kurz-${++lastCourseKey}`, siteId: null, techniqueId: null, machineId: null, note: '' })

export const courseFilled = (c: CourseValues) => !!(c.siteId || c.techniqueId || c.machineId || c.note.trim())

export const emptyValues: NewSeriesValues = {
  mode: 'existing',
  patientId: null,
  birthNumber: '',
  lastName: '',
  firstName: '',
  number: '',
  ctSimulationDate: null,
  contouringDate: null,
  startDate: null,
  note: '',
  // Courses are created by default; the Kurz step's „Přeskočit“ turns this off.
  addCourse: true,
  courses: [newCourse()],
}

/** What the wizard opens with: CT simulace on today (on a weekend or holiday, the last working day before it). */
export const initialValues = (): NewSeriesValues => ({ ...emptyValues, ctSimulationDate: lastWorkingDay(), courses: [newCourse()] })

export const toId = (v: string | null) => (v ? Number(v) : null)
export const blank = (v: string) => (v.trim() ? v.trim() : null)
