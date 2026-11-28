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

export const FILTER_LABEL: Record<string, string> = {
  StartingWithin3Days: 'Zahájení do 3 dnů',
  ReadyForPlanning: 'Čeká na plánování',
  IncompleteRecords: 'Neúplné záznamy',
  ContouringOverdue: 'Konturace po termínu',
  All: 'Všechny série',
}

export const assistantTools = { findSeries }

export type FindSeriesInput = { search?: string; filter?: string }
export type FindSeriesOutput = { total: number; items: ReturnType<typeof compact>[] }
