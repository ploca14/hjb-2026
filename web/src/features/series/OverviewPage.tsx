import { Link, useNavigate } from '@tanstack/react-router'
import { Button } from '../../ui/Button'
import { Badge } from '../../ui/Badge'
import { formatDate, formatDateShort, relativeDays } from '../../ui/format'
import { PageHeader } from '../../ui/PageHeader'
import { Empty, ErrorBox, Loading } from '../../ui/States'
import { FilterBar } from './filters'
import { useSeriesFilters } from './useSeriesFilters'
import { useLookups, useSeriesList, type SeriesFilter, type SeriesListItem } from './queries'
import { STEP_LABELS } from './steps'
import { StepLegend, StepStrip } from './StepStrip'
import { ViewSwitch } from './ViewSwitch'

const PAGE_SIZE = 50

export function OverviewPage() {
  const { filter, machineId, search, page, set } = useSeriesFilters()
  const { data, isLoading, error, isFetching } = useSeriesList({ filter, machineId, search, page, pageSize: PAGE_SIZE })
  const pages = data ? Math.max(1, Math.ceil(data.total / PAGE_SIZE)) : 1

  return (
    <div>
      <PageHeader
        title="Přehled sérií"
        subtitle={data ? `${data.total} sérií${isFetching ? ' · obnovuji…' : ''}` : undefined}
        actions={<ViewSwitch current="overview" />}
      />
      {data && <Kpis kpis={data.kpis} onFilter={(f) => set({ f })} active={filter} />}
      <FilterBar />
      {error && <ErrorBox error={error} />}
      {isLoading && <Loading />}
      {data && (
        <div className="overflow-hidden rounded-lg border border-line bg-white">
          <div className="hidden grid-cols-[minmax(9rem,1.2fr)_minmax(5.5rem,0.7fr)_minmax(8rem,1fr)_9.5rem_minmax(10rem,0.9fr)_minmax(9rem,1fr)] gap-3 border-b border-line bg-canvas px-3 py-2 text-xs font-bold uppercase tracking-wide text-muted lg:grid">
            <span>Pacient</span>
            <span>Série / kurzy</span>
            <span>Lokalita · technika · přístroj</span>
            <span>Kroky</span>
            <span>Zakreslení · R&amp;V · zahájení</span>
            <span>Kdo má sérii</span>
          </div>
          {data.items.length === 0 && <Empty>Žádné série neodpovídají filtru.</Empty>}
          <ul>
            {data.items.map((s) => (
              <SeriesRow key={s.id} s={s} />
            ))}
          </ul>
        </div>
      )}
      {data && pages > 1 && (
        <div className="mt-3 flex items-center justify-center gap-3 text-sm">
          <Button variant="secondary" disabled={page <= 1} onClick={() => set({ p: page - 1 })}>
            ← Předchozí
          </Button>
          <span>
            Strana {page} z {pages}
          </span>
          <Button variant="secondary" disabled={page >= pages} onClick={() => set({ p: page + 1 })}>
            Další →
          </Button>
        </div>
      )}
      <div className="mt-3">
        <StepLegend />
      </div>
    </div>
  )
}

function Kpis({
  kpis,
  onFilter,
  active,
}: {
  kpis: { contouringOverdue: number; waitingForPlanner: number; startingWithin3Days: number; awaitingVerification: number }
  onFilter: (f: SeriesFilter) => void
  active: SeriesFilter
}) {
  const tiles: { label: string; value: number; filter?: SeriesFilter; warn?: boolean; hint: string }[] = [
    { label: 'Nezakresleno včas', value: kpis.contouringOverdue, filter: 'ContouringOverdue', warn: true, hint: 'Konturace po termínu' },
    { label: 'Čeká na plánujícího', value: kpis.waitingForPlanner, filter: 'IncompleteRecords', warn: true, hint: 'Zakreslení zadané, chybí plánující' },
    { label: 'Zahájení do 3 dnů', value: kpis.startingWithin3Days, filter: 'StartingWithin3Days', hint: 'Start dnes až za 3 dny' },
    { label: 'K ověření (QA)', value: kpis.awaitingVerification, hint: 'Otevřené ověření kurzu' },
  ]
  return (
    <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
      {tiles.map((t) => {
        const warn = t.warn && t.value > 0
        const Tag = t.filter ? 'button' : 'div'
        return (
          <Tag
            key={t.label}
            type={t.filter ? 'button' : undefined}
            onClick={t.filter ? () => onFilter(t.filter!) : undefined}
            className={`rounded-lg border p-3 text-left transition-colors ${
              warn ? 'border-warn/40 bg-warn-bg' : 'border-line bg-white'
            } ${t.filter ? 'hover:border-action' : ''} ${t.filter && active === t.filter ? 'ring-2 ring-action' : ''}`}
            title={t.hint}
          >
            <div className={`text-3xl font-bold ${warn ? 'text-warn' : 'text-ink'}`}>{t.value}</div>
            <div className={`text-sm ${warn ? 'text-warn' : 'text-muted'}`}>{t.label}</div>
          </Tag>
        )
      })}
    </div>
  )
}

function SeriesRow({ s }: { s: SeriesListItem }) {
  const navigate = useNavigate()
  const { data: lookups } = useLookups()
  const current = s.currentStep ? (lookups?.steps.find((x) => x.step === s.currentStep)?.displayName ?? STEP_LABELS[s.currentStep]) : null
  const currentLate = s.steps.some((x) => x.step === s.currentStep && x.isLate)
  const late = s.highlights.hasOverdueStep
  const unique = (xs: (string | null)[]) => [...new Set(xs.filter(Boolean))].join(', ')

  return (
    <li
      className={`grid cursor-pointer grid-cols-1 gap-2 border-b border-line px-3 py-2.5 last:border-b-0 hover:bg-canvas sm:grid-cols-2 lg:grid-cols-[minmax(9rem,1.2fr)_minmax(5.5rem,0.7fr)_minmax(8rem,1fr)_9.5rem_minmax(10rem,0.9fr)_minmax(9rem,1fr)] lg:items-center lg:gap-3 ${
        late ? 'border-l-4 border-l-warn' : 'border-l-4 border-l-transparent'
      }`}
      onClick={() => navigate({ to: '/series/$id', params: { id: String(s.id) } })}
    >
      <div className="min-w-0">
        <Link to="/series/$id" params={{ id: String(s.id) }} className="font-bold text-ink hover:text-action" onClick={(e) => e.stopPropagation()}>
          {s.lastName} {s.firstName}
        </Link>
        <div className="text-xs text-muted tabular-nums">{s.birthNumber}</div>
      </div>
      <div className="flex flex-wrap items-center gap-1">
        <Badge tone="info">{s.code}</Badge>
        {s.courses.map((c) => (
          <span key={c.id} className="text-xs text-muted">
            {c.code}
          </span>
        ))}
        {s.courses.length === 0 && <Badge tone="warn">bez kurzu</Badge>}
        {s.hasOpenDataIssue && <Badge tone="warn" title="Otevřená datová chyba">datová chyba</Badge>}
      </div>
      <div className="min-w-0 text-sm">
        <div className="truncate">{unique(s.courses.map((c) => c.siteName)) || <span className="text-muted">–</span>}</div>
        <div className="text-xs text-muted">
          {unique(s.courses.map((c) => c.techniqueName)) || '–'} · {unique(s.courses.map((c) => c.machineName)) || '–'}
        </div>
      </div>
      <StepStrip steps={s.steps} />
      <div className="text-sm tabular-nums">
        <div className={s.highlights.missingContouringDate ? 'text-warn' : ''}>
          <span className="text-xs text-muted">Zakr. </span>
          {s.contouringDate ? formatDate(s.contouringDate) : <span className="rounded bg-warn-bg px-1 text-xs font-bold">chybí</span>}
        </div>
        <div className="whitespace-nowrap">
          <span className="text-xs text-muted">R&amp;V </span>
          {formatDateShort(s.recordAndVerifyDate) || '–'}
          <span className="text-xs text-muted"> · Start </span>
          {formatDateShort(s.startDate) || '–'}
        </div>
        {s.daysToStart !== null && s.daysToStart >= 0 && (
          <div className={`text-xs font-bold ${s.daysToStart <= 3 ? 'text-action-dark' : 'text-muted'}`}>{relativeDays(s.daysToStart)}</div>
        )}
      </div>
      <div className="min-w-0 text-sm">
        {current ? (
          <>
            <div className={currentLate ? 'font-bold text-warn' : 'text-muted'}>
              {current}
              {currentLate && ' · po termínu'}
            </div>
            <div className={`truncate ${s.currentAssigneeName ? 'font-bold' : 'text-muted'}`}>
              {s.currentAssigneeName ?? 'nepřiřazeno'}
            </div>
          </>
        ) : (
          <span className="text-ok">vše hotovo</span>
        )}
        {s.highlights.missingPlanner && <Badge tone="warn">chybí plánující</Badge>}
      </div>
    </li>
  )
}
