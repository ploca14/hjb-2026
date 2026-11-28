import { Link } from '@tanstack/react-router'
import { ArrowRight, ChevronRight } from 'lucide-react'
import { cn } from '../../lib/cn'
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

type Item = FindSeriesOutput['items'][number]

// One flag per row, said in words; the dot only repeats it.
function flag(s: Item): { label: string; tone: 'warn' | 'caution' } | null {
  if (s.highlights.hasOverdueStep) return { label: 'Po termínu', tone: 'warn' }
  if (s.highlights.missingContouringDate) return { label: 'Chybí zakreslení', tone: 'caution' }
  if (s.highlights.missingPlanner) return { label: 'Bez plánujícího', tone: 'caution' }
  return null
}

/** A tool result shown as UI, so the model doesn't have to write the list out. */
export function SeriesResults({ input, output }: SeriesResult) {
  const title = input.search ? `Hledání „${input.search}“` : FILTER_LABEL[input.filter ?? 'All']
  const rest = output.total - Math.min(output.items.length, SHOWN)
  return (
    <section className="overflow-hidden rounded-xl border border-line bg-surface">
      <header className="flex items-baseline gap-1.5 px-3 pt-2.5 pb-1 text-small">
        <span className="font-medium">{title}</span>
        <span className="text-muted tabular-nums">{output.total}</span>
      </header>
      {output.items.length === 0 ? (
        <p className="m-0 px-3 pb-2.5 text-small text-muted">Nic nenalezeno.</p>
      ) : (
        <ul className="m-0 flex list-none flex-col p-1 pt-0">
          {output.items.slice(0, SHOWN).map((s) => {
            const f = flag(s)
            return (
              <li key={s.seriesId}>
                <Link
                  to="/series/$id"
                  params={{ id: String(s.seriesId) }}
                  className="group/row flex items-center gap-2 rounded-lg px-2 py-1.5 text-ink no-underline transition-colors duration-150 hover:bg-subtle focus-visible:outline-2 focus-visible:outline-ink motion-reduce:transition-none"
                >
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline gap-1.5 leading-5">
                      <span className="truncate font-medium">{s.patient}</span>
                      <span className="shrink-0 text-small text-muted">{s.series}</span>
                    </span>
                    <span className="flex items-center gap-1.5 text-small leading-5 text-muted">
                      {f && (
                        <span className={cn('flex shrink-0 items-center gap-1', f.tone === 'warn' && 'text-warn')}>
                          <span
                            aria-hidden
                            className={cn('size-1.5 rounded-full', f.tone === 'warn' ? 'bg-warn' : 'bg-caution')}
                          />
                          {f.label}
                          <span aria-hidden className="text-muted">
                            ·
                          </span>
                        </span>
                      )}
                      <span className="truncate">
                        {s.currentStep ?? 'Hotovo'} · {startLabel(s.daysToStart)}
                      </span>
                    </span>
                  </span>
                  <ChevronRight
                    size={14}
                    strokeWidth={1.75}
                    className="shrink-0 text-muted opacity-0 transition-opacity duration-150 group-hover/row:opacity-100 group-focus-visible/row:opacity-100 motion-reduce:transition-none"
                    aria-hidden
                  />
                </Link>
              </li>
            )
          })}
        </ul>
      )}
      {rest > 0 && (
        <Link
          to="/"
          search={{ f: input.filter, q: input.search }}
          className="flex items-center gap-1 border-t border-line px-3 py-2 text-small text-muted no-underline transition-colors duration-150 hover:text-ink motion-reduce:transition-none"
        >
          Zobrazit všech {output.total} v přehledu
          <ArrowRight size={14} strokeWidth={1.75} aria-hidden />
        </Link>
      )}
    </section>
  )
}
