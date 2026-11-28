import { Button } from '../../components/ui/Button'
import { formatDateTime } from '../../ui/format'
import type { SeriesDetail } from '../series/queries'
import { useSeriesHistory } from './shared'

/** The last three entries of the series history (what, who, when), next to the tree; „Celá historie“ opens the tab. */
export function RecentChanges({ s, onAll }: { s: SeriesDetail; onAll: () => void }) {
  const { data } = useSeriesHistory(s.id)
  const last = [...(data ?? [])].sort((a, b) => b.occurredAt.localeCompare(a.occurredAt)).slice(0, 3)
  if (last.length === 0) return null

  return (
    <section aria-labelledby="recent-title" className="rounded-lg border border-line bg-surface p-2 shadow-card">
      <header className="flex min-h-8 items-center justify-between gap-2 pl-2">
        <h2 id="recent-title" className="m-0 text-label font-semibold text-muted uppercase">
          Poslední změny
        </h2>
        <Button key="all-history" type="button" variant="ghost" size="sm" onClick={onAll}>
          Celá historie
        </Button>
      </header>
      <ol className="m-0 flex list-none flex-col gap-3 px-2 pt-2 pb-2">
        {last.map((e) => (
          <li key={e.id} className="flex min-w-0 flex-col gap-0.5">
            <span title={e.summary} className="truncate text-body text-ink">
              {e.summary}
            </span>
            <span className="truncate text-small text-muted tabular-nums">
              {e.actor} · {formatDateTime(e.occurredAt)}
            </span>
          </li>
        ))}
      </ol>
    </section>
  )
}
