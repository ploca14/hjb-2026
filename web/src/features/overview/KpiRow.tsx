import { KpiTile, type KpiTone } from '../../components/ui/KpiTile'
import type { Schemas } from '../../app/api'
import type { SeriesFilter } from '../series/queries'

type Kpis = Schemas['SeriesKpisDto']

type Tile = { title: string; value: number; hint: string; filter?: SeriesFilter; tone?: KpiTone }

/** KPI tiles; the ones with a filter toggle it (pressed = active). Counts ignore the active filter (API). */
export function KpiRow({ kpis, active, onFilter }: { kpis: Kpis; active: SeriesFilter; onFilter: (f: SeriesFilter) => void }) {
  const tiles: Tile[] = [
    {
      title: 'Nezakresleno včas',
      value: kpis.contouringOverdue,
      hint: 'Konturace po termínu',
      filter: 'ContouringOverdue',
      tone: kpis.contouringOverdue > 0 ? 'warn' : 'default',
    },
    {
      title: 'Zahájení do 3 dnů',
      value: kpis.startingWithin3Days,
      hint: 'Start dnes až za 3 dny',
      filter: 'StartingWithin3Days',
      tone: 'brand',
    },
    {
      title: 'Čeká na plánujícího',
      value: kpis.waitingForPlanner,
      hint: 'Zakreslení zadané, chybí plánující',
      filter: 'IncompleteRecords',
    },
    { title: 'K ověření (QA)', value: kpis.awaitingVerification, hint: 'Otevřené ověření kurzu' },
  ]

  return (
    <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
      {tiles.map((t) =>
        t.filter ? (
          <KpiTile
            key={t.title}
            title={t.title}
            value={t.value}
            hint={t.hint}
            tone={t.tone}
            pressed={active === t.filter}
            onPressedChange={(pressed) => onFilter(pressed ? t.filter! : 'All')}
          />
        ) : (
          <StaticKpi key={t.title} {...t} />
        ),
      )}
    </div>
  )
}

/** Same look as KpiTile for a count that has no matching list filter. */
function StaticKpi({ title, value, hint }: Tile) {
  return (
    <div className="flex min-w-0 flex-col items-start gap-1 rounded-lg border border-line bg-surface p-4 text-ink">
      <span className="text-small font-medium text-ink-2">{title}</span>
      <span className="text-display font-semibold tabular-nums">{value}</span>
      <span className="text-caption text-muted">{hint}</span>
    </div>
  )
}
