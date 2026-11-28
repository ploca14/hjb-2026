import { tool } from 'ai'
import { z } from 'zod'
import { api, unwrap, type Schemas } from '../../app/api'
import { roleLabel } from '../../ui/format'
import { P } from '../../app/permissions'

const STEP_CS: Record<Schemas['WorkflowStep'], string> = {
  CtSimulation: 'CT simulace',
  DataDownload: 'Stažení dat',
  Contouring: 'Konturace',
  Planning: 'Plánování',
  Verification: 'Ověření (QA)',
  RecordAndVerify: 'Zadání do R&V',
  Start: 'Zahájení',
}

/** Which role completes each step (from the lookups), so the agent can tell "not yours" before it tries. */
let stepRoles: Promise<Map<string, string | null>> | null = null
function loadStepRoles() {
  stepRoles ??= unwrap(api.GET('/api/lookups'))
    .then((l) => new Map(l.steps.map((d) => [d.step, d.responsibleRole ? (roleLabel[d.responsibleRole] ?? d.responsibleRole) : null])))
    .catch((e) => {
      stepRoles = null
      throw e
    })
  return stepRoles
}

/** What the model sees about one series: enough to answer, nothing more (no birth number). */
function compact(s: Schemas['SeriesListItemDto'], roles: Map<string, string | null>, meId: number | null) {
  const mine = s.currentAssigneeUserId != null && s.currentAssigneeUserId === meId
  return {
    seriesId: s.id,
    patient: `${s.lastName} ${s.firstName}`,
    series: s.code,
    currentStep: s.currentStep ? STEP_CS[s.currentStep] : null,
    // Who may press the done button („Konturace je hotová“) on the current step; null = the system completes it.
    currentStepRole: s.currentStep ? (roles.get(s.currentStep) ?? null) : null,
    // Whose the open step is, decided here from user ids, so the model never has to match (or invent) names.
    currentAssignee: mine ? `${s.currentAssigneeName} (přihlášený uživatel)` : s.currentAssigneeName,
    currentStepOwner: !s.currentStep ? null : mine ? 'přihlášený uživatel' : s.currentAssigneeUserId == null ? 'nikdo' : 'jiný uživatel',
    contouringDate: s.contouringDate,
    startDate: s.startDate,
    daysToStart: s.daysToStart,
    highlights: s.highlights,
  }
}

const findSeries = tool({
    description:
      'Vyhledá aktivní ozařovací série. Použij pro otázky na konkrétního pacienta (search = příjmení) ' +
      'nebo na to, co je potřeba řešit (filter). Vrací max. 20 sérií a souhrnná čísla (kpis). ' +
      'U série je aktuální krok, role, která ho dokončuje (currentStepRole), jeho řešitel (currentAssignee) ' +
      'a čí ten krok je (currentStepOwner: přihlášený uživatel / jiný uživatel / nikdo).',
    inputSchema: z.object({
      search: z.string().optional().describe('Příjmení nebo jeho část, bez diakritiky není potřeba.'),
      filter: z
        .enum(['All', 'StartingWithin3Days', 'ReadyForPlanning', 'IncompleteRecords', 'ContouringOverdue'])
        .optional()
        .describe(
          'StartingWithin3Days = zahájení do 3 dnů, ReadyForPlanning = čeká na plánování, ' +
            'IncompleteRecords = neúplné záznamy, ContouringOverdue = konturace po termínu.',
        ),
    }),
    execute: async ({ search, filter }) => {
      const [res, roles, me] = await Promise.all([
        unwrap(api.GET('/api/series', { params: { query: { search, filter, pageSize: 20 } } })),
        loadStepRoles().catch(() => new Map<string, string | null>()),
        unwrap(api.GET('/api/auth/me')).catch(() => null),
      ])
      return { total: res.total, kpis: res.kpis, items: res.items.map((s) => compact(s, roles, me?.id ?? null)) }
    },
})

export const FILTER_LABEL: Record<string, string> = {
  StartingWithin3Days: 'Zahájení do 3 dnů',
  ReadyForPlanning: 'Čeká na plánování',
  IncompleteRecords: 'Neúplné záznamy',
  ContouringOverdue: 'Konturace po termínu',
  All: 'Všechny série',
}

/** Who works here and in which role, so the agent can say „David is a physicist, Konturace is a doctor's step“. */
const findPeople = tool({
  description:
    'Najde pracovníky podle jména nebo příjmení a vrátí jejich roli. Použij, když uživatel chce kroku přiřadit ' +
    'člověka, který mezi možnostmi pole řešitele kroku („Řešitel kroku <krok>“ / „Řešitel – <krok>“) není, abys mohl říct proč (jiná role).',
  inputSchema: z.object({ name: z.string().describe('Jméno nebo příjmení, stačí část.') }),
  execute: async ({ name }) => {
    const l = await unwrap(api.GET('/api/lookups'))
    const plain = (t: string) => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
    const want = plain(name.trim())
    return l.users
      .filter((u) => plain(u.displayName).includes(want))
      .slice(0, 10)
      .map((u) => ({ name: u.displayName, role: roleLabel[u.roleName] ?? u.roleDisplayName }))
  },
})

const PROPOSAL_CS: Record<Schemas['IntakeProposal'], string> = {
  NewPatientAndSeries: 'nový pacient + série',
  ExistingPatientNewSeries: 'existující pacient – jen nová série',
  SeriesExists: 'série už existuje – potvrzení ji přeskočí',
}

const plainName = (t: string) => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim()

/** One pending CT intake row as the model sees it (no birth number): what confirming it would do and why it isn't safe. */
export type IntakeRowInfo = {
  id: number
  patient: string
  course: string
  ctDate: string
  proposal: string
  /** The patient already in the system with the same birth number, or null for a new patient. */
  existingPatient: string | null
  warnings: string[]
  /** Matches an existing patient (same birth number and name) and adds a new series: safe to confirm. */
  safe: boolean
}

/** Pending rows of „Import z CT“, each checked against the patient the birth number belongs to. */
export async function pendingIntake(): Promise<IntakeRowInfo[]> {
  const rows = await unwrap(api.GET('/api/intake', { params: { query: { status: 'Pending' } } }))
  const ids = [...new Set(rows.flatMap((r) => (r.patientId ? [r.patientId] : [])))]
  const patients = new Map(
    await Promise.all(
      ids.map(async (id) => [id, await unwrap(api.GET('/api/patients/{id}', { params: { path: { id } } })).catch(() => null)] as const),
    ),
  )
  return rows.map((r) => {
    const p = r.patientId ? patients.get(r.patientId) : null
    const warnings: string[] = []
    const sameName = !p || (plainName(p.lastName) === plainName(r.lastName) && plainName(p.firstName) === plainName(r.firstName))
    if (p && !sameName)
      warnings.push(
        `Rodné číslo z CT patří v aplikaci pacientovi ${p.lastName} ${p.firstName}, ale CT posílá jméno ${r.lastName} ${r.firstName}. ` +
          'Potvrzení by založilo sérii k pacientovi ' + `${p.lastName} ${p.firstName}; nejdřív je potřeba ověřit, kdo to je.`,
      )
    if (r.proposal === 'SeriesExists')
      warnings.push(`Série ${r.courseCode.replace(/\..*/, '')} u pacienta už existuje; potvrzení nic nezaloží, záznam se jen přeskočí.`)
    return {
      id: r.id,
      patient: `${r.lastName} ${r.firstName}`,
      course: r.courseCode,
      ctDate: r.ctSimulationDate,
      proposal: PROPOSAL_CS[r.proposal],
      existingPatient: p ? `${p.lastName} ${p.firstName}` : null,
      warnings,
      safe: r.proposal === 'ExistingPatientNewSeries' && warnings.length === 0,
    }
  })
}

const findIntake = tool({
  description:
    'Záznamy z CT simulátoru čekající na potvrzení (stránka „Import z CT“). U každého: pacient, kurz, datum CT, co potvrzení ' +
    'udělá (proposal), existující pacient se stejným rodným číslem (existingPatient, null = nový pacient), upozornění (warnings) ' +
    'a safe = sedí na existujícího pacienta a dá se bezpečně potvrdit. canConfirm = přihlášený smí potvrzovat import.',
  inputSchema: z.object({}),
  execute: async () => {
    const [rows, me] = await Promise.all([pendingIntake(), unwrap(api.GET('/api/auth/me')).catch(() => null)])
    const count = (f: (r: IntakeRowInfo) => boolean) => rows.filter(f).length
    return {
      canConfirm: !!me?.permissions.includes(P.intakeConfirm),
      whoCanConfirm: 'radiologický fyzik nebo administrátor (oprávnění „Potvrzovat a zamítat import“)',
      total: rows.length,
      counts: {
        safeExistingPatient: count((r) => r.safe),
        newPatient: count((r) => r.existingPatient === null),
        withWarnings: count((r) => r.warnings.length > 0),
      },
      rows,
    }
  },
})

export const assistantTools = { findSeries, findPeople, findIntake }

export type FindSeriesInput = { search?: string; filter?: string }
export type FindSeriesOutput = { total: number; items: ReturnType<typeof compact>[] }
