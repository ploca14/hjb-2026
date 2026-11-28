import type { Schemas } from '../../app/api'
import { formatBirthNumber } from './birthNumber'

export type Patient = Schemas['PatientDto']

export const patientLabel = (p: Patient) => `${p.lastName} ${p.firstName} · ${formatBirthNumber(p.birthNumber)}`

export const seriesCount = (n: number) => (n === 0 ? 'zatím bez série' : n === 1 ? '1 série' : n < 5 ? `${n} série` : `${n} sérií`)
