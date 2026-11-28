import { Link } from '@tanstack/react-router'
import { ChevronRight } from 'lucide-react'
import { Pill } from '../../components/ui/Pill'
import type { FindSeriesInput, FindSeriesOutput } from './tools'

export type SeriesResult = { input: FindSeriesInput; output: FindSeriesOutput }

export const FILTER_LABEL: Record<string, string> = {
  StartingWithin3Days: 'Zahájení do 3 dnů',
  ReadyForPlanning: 'Čeká na plánování',
  IncompleteRecords: 'Neúplné záznamy',
  ContouringOverdue: 'Konturace po termínu',
  All: 'Všechny série',
}

const SHOWN = 5

function startLabel(days: number | null): string {
  if (days === null) return 'bez data zahájení'
  if (days < 0) return `start před ${-days} ${-days === 1 ? 'dnem' : 'dny'}`
  if (days === 0) return 'start dnes'
  if (days === 1) return 'start zítra'
  return `start za ${days} ${days < 5 ? 'dny' : 'dní'}`
}

/** A tool result shown as UI, so the model doesn't have to write the list out. */
export function SeriesResults({ input, output }: SeriesResult) {
  const title = input.search ? `Hledání „${input.search}“` : FILTER_LABEL[input.filter ?? 'All']
  const rest = output.total - Math.min(output.items.length, SHOWN)
  return (
    <section className="overflow-hidden rounded-lg border border-line bg-surface">
      <header className="flex items-baseline justify-between gap-2 border-b border-line px-3 py-2 text-small">
        <span className="font-semibold">{title}</span>
        <span className="text-muted tabular-nums">{output.total}</span>
      </header>
      {output.items.length === 0 ? (
        <p className="m-0 px-3 py-2 text-small text-muted">Nic nenalezeno.</p>
      ) : (
        <ul className="m-0 list-none p-0">
          {output.items.slice(0, SHOWN).map((s) => (
            <li key={s.seriesId} className="border-b border-line last:border-b-0">
              <Link
                to="/series/$id"
                params={{ id: String(s.seriesId) }}
                className="flex items-center gap-2 px-3 py-2 text-ink no-underline hover:bg-subtle"
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">
                    {s.patient} <span className="font-normal text-muted">{s.series}</span>
                  </span>
                  <span className="block truncate text-small text-muted">
                    {s.currentStep ?? 'Hotovo'}
                    {s.currentAssignee ? ` · ${s.currentAssignee}` : ''} · {startLabel(s.daysToStart)}
                  </span>
                </span>
                {s.highlights.hasOverdueStep ? (
                  <Pill tone="warn">po termínu</Pill>
                ) : s.highlights.missingContouringDate ? (
                  <Pill tone="caution">chybí zakreslení</Pill>
                ) : s.highlights.missingPlanner ? (
                  <Pill tone="caution">bez plánujícího</Pill>
                ) : null}
                <ChevronRight size={16} className="shrink-0 text-muted" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      )}
      {rest > 0 && (
        <Link
          to="/"
          search={{ f: input.filter, q: input.search }}
          className="block border-t border-line px-3 py-2 text-small font-medium text-ink no-underline hover:bg-subtle"
        >
          Zobrazit všech {output.total} v přehledu
        </Link>
      )}
    </section>
  )
}
