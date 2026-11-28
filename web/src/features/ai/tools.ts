import { tool } from 'ai'
import { z } from 'zod'
import { api, unwrap, type Schemas } from '../../app/api'

const STEP_CS: Record<Schemas['WorkflowStep'], string> = {
  CtSimulation: 'CT simulace',
  DataDownload: 'Stažení dat',
  Contouring: 'Konturace',
  Planning: 'Plánování',
  Verification: 'Ověření (QA)',
  RecordAndVerify: 'Zadání do R&V',
  Start: 'Zahájení',
}

/** What the model sees about one series: enough to answer, nothing more (no birth number). */
function compact(s: Schemas['SeriesListItemDto']) {
  return {
    seriesId: s.id,
    patient: `${s.lastName} ${s.firstName}`,
    series: s.code,
    currentStep: s.currentStep ? STEP_CS[s.currentStep] : null,
    currentAssignee: s.currentAssigneeName,
    contouringDate: s.contouringDate,
    startDate: s.startDate,
    daysToStart: s.daysToStart,
    highlights: s.highlights,
  }
}

const findSeries = tool({
    description:
      'Vyhledá aktivní ozařovací série. Použij pro otázky na konkrétního pacienta (search = příjmení) ' +
      'nebo na to, co je potřeba řešit (filter). Vrací max. 20 sérií a souhrnná čísla (kpis).',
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
      const res = await unwrap(api.GET('/api/series', { params: { query: { search, filter, pageSize: 20 } } }))
      return { total: res.total, kpis: res.kpis, items: res.items.map(compact) }
    },
})

type StepName = Schemas['WorkflowStep']
const STEP_NAMES = Object.keys(STEP_CS) as [StepName, ...StepName[]]

// Accent- and case-insensitive, so "balogova" finds "Balogová" and "fyzik d" finds "Fyzik D.".
const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

/** What the person confirms. Built from current data, so ids are real and the step is in the right state. */
export type Proposal = {
  action: 'complete' | 'assign'
  seriesId: number
  patient: string
  series: string
  stepId: number
  stepName: string
  /** complete: who gets the next step (optional). assign: who gets this step. */
  assigneeId: number | null
  assigneeName: string | null
  nextStepName: string | null
}

export type ProposeOutput = { ok: true; proposal: Proposal } | { ok: false; reason: string; candidates?: string[] }

const proposeStepChange = tool({
  description:
    'Připraví návrh změny kroku, který uživatel potvrdí tlačítkem: dokončení kroku (action=complete, volitelně komu ' +
    'předat další krok) nebo přiřazení řešitele (action=assign). Nic nemění. seriesId získej nejdřív z findSeries. ' +
    'Když vrátí ok=false s candidates, zeptej se uživatele, koho myslí.',
  inputSchema: z.object({
    seriesId: z.number().int().describe('seriesId z findSeries.'),
    patient: z.string().describe('Příjmení pacienta, jak ho uživatel řekl. Slouží ke kontrole, že seriesId patří jemu.'),
    action: z.enum(['complete', 'assign']),
    step: z
      .enum(STEP_NAMES)
      .optional()
      .describe('Krok. Když chybí: complete = aktuální otevřený krok, assign = další krok, který nemá řešitele.'),
    assignee: z
      .string()
      .optional()
      .describe('Jméno řešitele tak, jak ho uživatel řekl (např. „fyzik D“). U complete je to předání dalšího kroku.'),
  }),
  execute: async ({ seriesId, patient: said, action, step, assignee }): Promise<ProposeOutput> => {
    const [s, lookups] = await Promise.all([
      unwrap(api.GET('/api/series/{id}', { params: { path: { id: seriesId } } })),
      unwrap(api.GET('/api/lookups')),
    ])
    const patient = `${s.patient.lastName} ${s.patient.firstName}`
    const open = s.steps.filter((x) => x.status === 'Open')
    // The model sometimes carries a wrong id across turns; never propose a change on someone else's series.
    if (!fold(patient).includes(fold(said)) && !fold(said).includes(fold(s.patient.lastName)))
      return {
        ok: false,
        reason: `seriesId ${seriesId} patří pacientovi ${patient}, ne „${said}“. Zjisti správné seriesId nástrojem findSeries.`,
      }

    const target =
      action === 'complete'
        ? open.find((x) => !step || x.step === step)
        : s.steps.find(
            (x) =>
              x.responsibleRole &&
              x.status !== 'Done' &&
              x.status !== 'NotApplicable' &&
              (step ? x.step === step : !x.assigneeUserId),
          )
    if (!target)
      return {
        ok: false,
        reason:
          action === 'complete'
            ? `U ${patient} ${s.code} není otevřený krok ${step ? STEP_CS[step] : ''}. Otevřené: ${open.map((x) => x.displayName).join(', ') || 'žádný'}.`
            : `U ${patient} ${s.code} není krok, kterému lze přiřadit řešitele.`,
      }

    // complete hands over the next pending step with a role (same rule as the series page).
    const handover =
      action === 'complete'
        ? s.steps.find((x) => x.order > target.order && x.status === 'Pending' && x.responsibleRole)
        : target
    let assigneeId: number | null = null
    let assigneeName: string | null = null
    if (assignee) {
      if (!handover?.responsibleRole) return { ok: false, reason: 'Po tomto kroku už není komu předat.' }
      const pool = lookups.users.filter((u) => u.roleName === handover.responsibleRole)
      const q = fold(assignee)
      const hits = pool.filter((u) => {
        const n = fold(u.displayName)
        return n.includes(q) || q.split(' ').every((w) => n.split(' ').some((part) => part.startsWith(w)))
      })
      if (hits.length !== 1)
        return {
          ok: false,
          reason:
            hits.length === 0
              ? `Pro krok ${handover.displayName} jsem nenašel „${assignee}“.`
              : `„${assignee}“ odpovídá více lidem.`,
          candidates: (hits.length ? hits : pool).map((u) => u.displayName),
        }
      assigneeId = hits[0].id
      assigneeName = hits[0].displayName
    } else if (action === 'assign')
      return {
        ok: false,
        reason: 'Chybí, komu krok přiřadit.',
        candidates: lookups.users.filter((u) => u.roleName === target.responsibleRole).map((u) => u.displayName),
      }

    return {
      ok: true,
      proposal: {
        action,
        seriesId,
        patient,
        series: s.code,
        stepId: target.id,
        stepName: target.displayName,
        assigneeId,
        assigneeName,
        nextStepName: action === 'complete' ? (handover?.displayName ?? null) : null,
      },
    }
  },
})

export const assistantTools = { findSeries, proposeStepChange }

export type FindSeriesInput = { search?: string; filter?: string }
export type FindSeriesOutput = { total: number; items: ReturnType<typeof compact>[] }
