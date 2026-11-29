import { InfoHint } from '../../components/ui/InfoHint'
import { KpiTile, warnIsStrong, type KpiTone } from '../../components/ui/KpiTile'
import type { Schemas } from '../../app/api'
import type { SeriesFilter } from '../series/queries'
import { useSeriesFilters } from '../series/useSeriesFilters'
import { useSeriesKpis } from './useSeriesKpis'

type Kpis = Schemas['SeriesKpisDto']

type Tile = { title: string; value: number; hint: string; definition: string; filter?: SeriesFilter; tone?: KpiTone }

export type KpiRowProps = {
  /** From a list response the page already has; without it the row loads its own. */
  kpis?: Kpis
  /** Defaults to the URL filter (?f=). */
  active?: SeriesFilter
  onFilter?: (f: SeriesFilter) => void
}

/** KPI tiles; the ones with a filter toggle it (pressed = active). Counts ignore the active filter (API). */
export function KpiRow({ kpis: given, active: activeProp, onFilter: onFilterProp }: KpiRowProps = {}) {
  const filters = useSeriesFilters()
  const { data: fetched } = useSeriesKpis(!given)
  const kpis = given ?? fetched
  const active = activeProp ?? filters.filter
  const onFilter = onFilterProp ?? ((f: SeriesFilter) => filters.set({ f }))
  if (!kpis) return <KpiSkeleton />

  const tiles: Tile[] = [
    {
      title: 'Nezakresleno včas',
      value: kpis.contouringOverdue,
      hint: 'Konturace po termínu',
      definition: 'Série, kde konturace není hotová a datum zakreslení už minulo. Klepnutím na dlaždici seznam vyfiltrujete.',
      filter: 'ContouringOverdue',
      tone: kpis.contouringOverdue > 0 ? 'warn' : 'default',
    },
    {
      title: 'Zahájení do 3 dnů',
      value: kpis.startingWithin3Days,
      hint: 'Start dnes až za 3 dny',
      definition: 'Série, u kterých ozařování začíná dnes až za 3 dny. Klepnutím zapnete filtr „Méně než 3 dny“.',
      filter: 'StartingWithin3Days',
      tone: 'brand',
    },
    {
      title: 'Čeká na plánujícího',
      value: kpis.waitingForPlanner,
      hint: 'Zakreslení zadané, chybí plánující',
      definition:
        'Datum zakreslení je zadané, ale plánování nemá přiřazeného fyzika. Klepnutí zapne filtr „Neúplné záznamy pacientů“, který ukáže i série bez data zakreslení nebo bez kurzu.',
      filter: 'IncompleteRecords',
    },
    {
      title: 'K ověření (QA)',
      value: kpis.awaitingVerification,
      hint: 'Otevřené ověření kurzu',
      definition: 'Série, kde aspoň jeden kurz čeká na ověření plánu fyzikem (QA). Tahle dlaždice seznam nefiltruje.',
    },
  ]

  return (
    <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
      {tiles.map((t) =>
        t.filter ? (
          // The hint sits beside the toggle, not in it, so the tile's name stays exactly "<value> <title>".
          <div key={t.title} className="relative min-w-0">
            <KpiTile
              title={t.title}
              value={t.value}
              hint={t.hint}
              tone={t.tone}
              pressed={active === t.filter}
              onPressedChange={(pressed) => onFilter(pressed ? t.filter! : 'All')}
              className="w-full pr-9"
            />
            <KpiHint tile={t} className="absolute top-[18px] right-4" />
          </div>
        ) : (
          <StaticKpi key={t.title} {...t} />
        ),
      )}
    </div>
  )
}

function KpiHint({ tile, className }: { tile: Tile; className?: string }) {
  return (
    <InfoHint label={tile.title} tone={warnIsStrong(tile.tone, tile.value) ? 'onStrong' : 'default'} align="end" className={className}>
      <span className="flex flex-col gap-1.5">
        <span>{tile.definition}</span>
        <span className="opacity-75">Počítá všechny aktivní série bez ohledu na zvolený filtr, přístroj a hledání.</span>
      </span>
    </InfoHint>
  )
}

/** Same look as KpiTile for a count that has no matching list filter. */
function StaticKpi(tile: Tile) {
  const { title, value, hint } = tile
  return (
    <div className="flex min-w-0 flex-col items-start gap-1 rounded-lg border border-line bg-surface p-4 text-ink">
      <span className="flex w-full items-center justify-between gap-2 text-small font-medium text-ink-2">
        {title}
        <KpiHint tile={tile} />
      </span>
      <span className="text-display font-semibold tabular-nums">{value}</span>
      <span className="text-caption text-muted">{hint}</span>
    </div>
  )
}

/** Holds the row's height while the KPIs load, so the toolbar below doesn't jump. */
function KpiSkeleton() {
  return (
    <div role="status" aria-label="Načítám přehled" className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
      {Array.from({ length: 4 }, (_, i) => (
        <div key={i} className="h-[118px] animate-pulse rounded-lg border border-line bg-surface motion-reduce:animate-none" />
      ))}
    </div>
  )
}
