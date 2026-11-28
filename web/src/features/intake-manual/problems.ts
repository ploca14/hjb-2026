import { coursePath, type CourseField, type FieldErrors, type FieldPath } from './schema'

type Problem = { title?: string; detail?: string; code?: string; errors?: Record<string, string[]> }

export type MappedProblem = { fields: FieldErrors; form: string | null }

/** What was being saved. A course carries its index, so its errors land on that course's fields. */
export type SaveStage = 'patient' | 'series' | { course: number }

const serverFields: Record<string, FieldPath> = {
  birthnumber: 'birthNumber',
  lastname: 'lastName',
  firstname: 'firstName',
  number: 'number',
  ctsimulationdate: 'ctSimulationDate',
  contouringdate: 'contouringDate',
  startdate: 'startDate',
  note: 'note',
}

const courseFields: Record<string, CourseField> = {
  siteid: 'siteId',
  techniqueid: 'techniqueId',
  machineid: 'machineId',
  note: 'note',
}

/** Maps an API ProblemDetails (DomainException code or ASP.NET validation errors) to form fields where it can. */
export function mapProblem(error: unknown, status: number, stage: SaveStage): MappedProblem {
  const p = (error && typeof error === 'object' ? error : {}) as Problem
  const message = p.title ?? p.detail ?? 'Uložení se nepodařilo.'
  const fields: FieldErrors = {}
  const course = typeof stage === 'object' ? stage.course : null
  const fieldOf = (name: string): FieldPath | undefined =>
    course != null ? (courseFields[name] ? coursePath(course, courseFields[name]) : undefined) : serverFields[name]

  if (status === 401) return { fields, form: 'Přihlášení vypršelo, přihlaste se znovu.' }
  if (status === 403) return { fields, form: 'Nemáte oprávnění zakládat série.' }

  if (p.errors) {
    const rest: string[] = []
    for (const [key, messages] of Object.entries(p.errors)) {
      const field = fieldOf(key.replace(/^\$\./, '').replace(/^req\./i, '').toLowerCase())
      if (field) fields[field] = messages[0]
      else rest.push(...messages)
    }
    return { fields, form: rest.length ? rest.join(' ') : Object.keys(fields).length ? null : message }
  }

  switch (p.code) {
    case 'InvalidBirthNumber':
    case 'BirthNumberExists':
      fields.birthNumber = message
      break
    case 'Validation':
      if (stage === 'patient') fields.lastName = message
      else return { fields, form: message }
      break
    case 'NumberTaken':
    case 'InvalidNumber':
      if (stage === 'series') fields.number = message
      else return { fields, form: message }
      break
    case 'InvalidReference': {
      const field = /lokalit/i.test(message) ? 'siteId' : /technik/i.test(message) ? 'techniqueId' : /přístroj/i.test(message) ? 'machineId' : null
      if (field && course != null) fields[coursePath(course, field)] = message
      else return { fields, form: message }
      break
    }
    default:
      return { fields, form: message }
  }
  return { fields, form: null }
}
