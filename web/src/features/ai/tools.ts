import { tool } from 'ai'
import { z } from 'zod'
import { api, unwrap, type Schemas } from '../../app/api'
import { roleLabel } from '../../ui/format'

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
    'člověka, který mezi možnostmi pole řešitele kroku („Změnit řešitele kroku <krok>“ / „Řešitel – <krok>“) není, abys mohl říct proč (jiná role).',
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

export const assistantTools = { findSeries, findPeople }

export type FindSeriesInput = { search?: string; filter?: string }
export type FindSeriesOutput = { total: number; items: ReturnType<typeof compact>[] }
