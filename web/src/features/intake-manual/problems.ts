import type { NewSeriesField } from './schema'

type Problem = { title?: string; detail?: string; code?: string; errors?: Record<string, string[]> }

export type MappedProblem = { fields: Partial<Record<NewSeriesField, string>>; form: string | null }

export type SaveStage = 'patient' | 'series' | 'course'

const serverFields: Record<string, NewSeriesField> = {
  birthnumber: 'birthNumber',
  lastname: 'lastName',
  firstname: 'firstName',
  number: 'number',
  ctsimulationdate: 'ctSimulationDate',
  contouringdate: 'contouringDate',
  startdate: 'startDate',
  note: 'note',
  siteid: 'siteId',
  techniqueid: 'techniqueId',
  machineid: 'machineId',
}

/** Maps an API ProblemDetails (DomainException code or ASP.NET validation errors) to form fields where it can. */
export function mapProblem(error: unknown, status: number, stage: SaveStage): MappedProblem {
  const p = (error && typeof error === 'object' ? error : {}) as Problem
  const message = p.title ?? p.detail ?? 'Uložení se nepodařilo.'
  const fields: MappedProblem['fields'] = {}

  if (status === 401 || status === 403) return { fields, form: 'Na zakládání sérií nemáte oprávnění.' }

  if (p.errors) {
    const rest: string[] = []
    for (const [key, messages] of Object.entries(p.errors)) {
      const name = key.replace(/^\$\./, '').replace(/^req\./i, '').toLowerCase()
      const field = stage === 'course' && name === 'note' ? 'courseNote' : serverFields[name]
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
    case 'InvalidReference':
      if (/lokalit/i.test(message)) fields.siteId = message
      else if (/technik/i.test(message)) fields.techniqueId = message
      else if (/přístroj/i.test(message)) fields.machineId = message
      else return { fields, form: message }
      break
    default:
      return { fields, form: message }
  }
  return { fields, form: null }
}
