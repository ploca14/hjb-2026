import { InfoHint } from '../../components/ui/InfoHint'
import { KpiTile, warnIsStrong, type KpiTone } from '../../components/ui/KpiTile'
import type { Schemas } from '../../app/api'
import type { SeriesFilter } from '../series/queries'
import type { QuickFilter } from '../classic/columnFilters'
import { useSeriesFilters } from '../series/useSeriesFilters'
import { useSeriesKpis } from './useSeriesKpis'

type Kpis = Schemas['SeriesKpisDto']

type Tile = { title: string; value: number; hint: string; definition: string; filter?: SeriesFilter; quick?: QuickFilter; tone?: KpiTone }

export type KpiRowProps = {
  /** From a list response the page already has; without it the row loads its own. */
  kpis?: Kpis
}

/**
 * KPI tiles; each one opens the list it counts (pressed = open). A tile's count ignores the chip, machine, search and
 * column filters, so pressing one clears those and shows exactly that many series.
 */
export function KpiRow({ kpis: given }: KpiRowProps = {}) {
  const filters = useSeriesFilters()
  const { data: fetched } = useSeriesKpis(!given)
  const kpis = given ?? fetched
  const isOpen = (t: Tile) => (t.quick ? filters.quick === t.quick : filters.filter === t.filter && !filters.quick)
  const open = (t: Tile, pressed: boolean) =>
    filters.set({ f: pressed ? t.filter : undefined, k: pressed ? t.quick : undefined, m: undefined, q: undefined, sl: undefined })
  if (!kpis) return <KpiSkeleton />

  const tiles: Tile[] = [
    {
      title: 'Po termínu',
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
    },
    {
      title: 'Čeká na plánujícího',
      value: kpis.waitingForPlanner,
      hint: 'Zakreslení zadané, chybí plánující',
      definition:
        'Datum zakreslení je zadané, ale plánování nemá přiřazeného fyzika. Klepnutím zobrazíte přesně tyto série.',
      quick: 'ceka-na-planujiciho',
    },
    {
      title: 'K ověření (QA)',
      value: kpis.awaitingVerification,
      hint: 'Otevřené ověření kurzu',
      definition: 'Série, kde aspoň jeden kurz čeká na ověření plánu fyzikem (QA). Klepnutím zobrazíte přesně tyto série.',
      quick: 'k-overeni',
    },
  ]

  return (
    <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
      {tiles.map((t) => (
        // The hint sits beside the toggle, not in it, so the tile's name stays exactly "<value> <title>".
        <div key={t.title} className="relative min-w-0">
          <KpiTile
            title={t.title}
            value={t.value}
            hint={t.hint}
            tone={t.tone}
            pressed={isOpen(t)}
            onPressedChange={(pressed) => open(t, pressed)}
            className="w-full pr-9"
          />
          <KpiHint tile={t} className="absolute top-[18px] right-4" />
        </div>
      ))}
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
