import { tool } from 'ai'
import { z } from 'zod'
import { api, unwrap, type Schemas } from '../../app/api'
import { roleLabel } from '../../ui/format'
import { P } from '../../app/permissions'
import { dayFull, defaultDay, snapWorkday } from '../dashboard/data'
import { batch, SERIES_FILTERS } from './batch'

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
        .enum(SERIES_FILTERS)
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
      // What a batch may contain: only series this tool returned (planBatch checks against it).
      batch.found(filter ?? (search ? `search:${search}` : undefined), res.items.map((s) => ({ seriesId: s.id, label: `${s.lastName} ${s.code}` })))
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
  /** The lookup of the patient behind the birth number failed (error, timeout): not checked, the person decides. */
  unchecked: boolean
}

/** How long one patient lookup may take before the row counts as not checked. */
export const PATIENT_LOOKUP_MS = 8000

/** Text of the warning on a row whose patient lookup failed; the guard and the model both see it. */
export const UNCHECKED_WARNING =
  'Nepodařilo se ověřit, komu rodné číslo z CT v aplikaci patří (dotaz na pacienta selhal). Záznam jsem nezkontroloval, ' +
  'nepotvrzuj ho: řekni uživateli, že ho nešlo ověřit, a ať ho zkontroluje a potvrdí sám.'

type PatientLookup = { ok: true; patient: Schemas['PatientDetailDto'] } | { ok: false }

/** The patient by id, or ok: false when the request fails, answers with an error or nothing, or takes too long. */
async function lookupPatient(id: number): Promise<PatientLookup> {
  const signal = AbortSignal.timeout(PATIENT_LOOKUP_MS)
  try {
    const patient = await unwrap(api.GET('/api/patients/{id}', { params: { path: { id } }, signal }))
    return patient ? { ok: true, patient } : { ok: false }
  } catch {
    return { ok: false }
  }
}

/** Pending rows of „Import z CT“, each checked against the patient the birth number belongs to. */
export async function pendingIntake(): Promise<IntakeRowInfo[]> {
  const rows = await unwrap(api.GET('/api/intake', { params: { query: { status: 'Pending' } }, signal: AbortSignal.timeout(PATIENT_LOOKUP_MS) }))
  const ids = [...new Set(rows.flatMap((r) => (r.patientId ? [r.patientId] : [])))]
  const patients = new Map(await Promise.all(ids.map(async (id) => [id, await lookupPatient(id)] as const)))
  return rows.map((r) => {
    const found = r.patientId ? patients.get(r.patientId) : null
    // A row that points at a patient we couldn't read is not "a new patient" and not "safe": nobody checked it.
    const unchecked = !!r.patientId && !found?.ok
    const p = found?.ok ? found.patient : null
    const warnings: string[] = []
    if (unchecked) warnings.push(UNCHECKED_WARNING)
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
      existingPatient: unchecked ? 'nepodařilo se ověřit' : p ? `${p.lastName} ${p.firstName}` : null,
      warnings,
      safe: !unchecked && r.proposal === 'ExistingPatientNewSeries' && warnings.length === 0,
      unchecked,
    }
  })
}

const findIntake = tool({
  description:
    'Záznamy z CT simulátoru čekající na potvrzení (stránka „Import z CT“). U každého: pacient, kurz, datum CT, co potvrzení ' +
    'udělá (proposal), existující pacient se stejným rodným číslem (existingPatient, null = nový pacient), upozornění (warnings) ' +
    'a safe = sedí na existujícího pacienta a dá se bezpečně potvrdit. unchecked = ověření selhalo: takový záznam nepotvrzuj a řekni, ' +
    'že ho nešlo ověřit. canConfirm = přihlášený smí potvrzovat import.',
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
        notChecked: count((r) => r.unchecked),
      },
      rows,
    }
  },
})

const hhmm = (v: string | null | undefined) => (v ? v.replace(/^0?(\d{1,2}):(\d{2}).*$/, '$1:$2') : null)

/**
 * Provoz LU1–LU5 for one day, read through the dashboard API (read-only). The page draws odzářeno / zbývá and the
 * machines' rows as plain graphics the bridge can't read; this gives the model the numbers the page shows.
 */
const machineDay = tool({
  description:
    'Provoz ozařovacích přístrojů LU1–LU5 za jeden den (stejná čísla jako stránka Provoz LU1–LU5, jen čtení). ' +
    'Pro každý přístroj: pacienti v plánu (patients), z toho odzářeno (completed) a zbývá (remaining), provoz od–do, ' +
    'stereotaxe, děti, nová nastavení, přerušení; a součty za všechny přístroje. ' +
    'Bez date vrátí den, který stránka Provoz LU1–LU5 ukazuje (vybraný den, jinak dnešek; víkend → pátek).',
  inputSchema: z.object({
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe('Jiný den YYYY-MM-DD. Bez něj den, který stránka ukazuje.'),
    machine: z.string().optional().describe('Jen jeden přístroj, např. „LU2“.'),
  }),
  execute: async ({ date, machine }) => {
    // The page's day: ?den= on the dashboard, else today (a weekend → Friday) capped at the last day with data.
    const base = await unwrap(api.GET('/api/dashboard/machines', { params: { query: {} } }))
    const onPage = window.location.pathname.startsWith('/dashboard') ? new URLSearchParams(window.location.search).get('den') : null
    const day = date ?? (onPage ? snapWorkday(onPage) : defaultDay(base.date))
    const res = day === base.date ? base : await unwrap(api.GET('/api/dashboard/machines', { params: { query: { date: day } } }))
    const rows = res.cells
      .filter((c) => c.day === day && (!machine || c.machine.toLowerCase() === machine.trim().toLowerCase()))
      .map((c) => {
        const active = c.treatedPatients > 0 || c.operatingHours > 0
        return {
          machine: c.machine,
          active,
          patients: c.treatedPatients,
          completed: c.completedPatients,
          remaining: c.remainingPatients,
          operating: active ? `${hhmm(c.firstStart) ?? '?'}–${hhmm(c.lastEnd) ?? '?'} (${c.operatingHours} h)` : 'bez provozu',
          stereotactic: c.stereotactic,
          paediatric: c.paediatric,
          newSetups: c.newSetups,
          interrupted: c.interrupted,
        }
      })
    const sum = (k: 'patients' | 'completed' | 'remaining') => rows.reduce((a, r) => a + (r.active ? r[k] : 0), 0)
    return {
      day,
      dayShown: dayFull(day),
      pageDay: !date,
      noData: day > base.date || !rows.some((r) => r.active),
      machines: rows,
      totals: { patients: sum('patients'), completed: sum('completed'), remaining: sum('remaining'), activeMachines: rows.filter((r) => r.active).length },
    }
  },
})

export const assistantTools = { findSeries, findPeople, findIntake, machineDay }

export type MachineDayInput = { date?: string; machine?: string }

export type FindSeriesInput = { search?: string; filter?: string }
export type FindSeriesOutput = { total: number; items: ReturnType<typeof compact>[] }
