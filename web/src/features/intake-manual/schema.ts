import { z } from 'zod'
import { checkBirthNumber } from './birthNumber'

export type PatientMode = 'existing' | 'new'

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
    siteId: z.string().nullable(),
    techniqueId: z.string().nullable(),
    machineId: z.string().nullable(),
    courseNote: z.string(),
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

    if (v.addCourse && !v.siteId && !v.techniqueId && !v.machineId)
      issue('siteId', 'Vyplňte aspoň lokalitu, techniku nebo přístroj, nebo kurz nezakládejte.')
  })

export type NewSeriesValues = z.input<typeof newSeriesSchema>
export type NewSeriesField = keyof NewSeriesValues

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
  addCourse: false,
  siteId: null,
  techniqueId: null,
  machineId: null,
  courseNote: '',
}

export const toId = (v: string | null) => (v ? Number(v) : null)
export const blank = (v: string) => (v.trim() ? v.trim() : null)
