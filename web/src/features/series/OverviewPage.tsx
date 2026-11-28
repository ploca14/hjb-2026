import { Link, useNavigate, useSearch } from '@tanstack/react-router'
import { Plus } from 'lucide-react'
import { useHasPermission } from '../../app/auth'
import { P } from '../../app/permissions'
import { SeriesToolbar } from '../../components/series/SeriesToolbar'
import { ViewSwitch } from '../../components/series/ViewSwitch'
import { PageHeader } from '../../components/shell/PageHeader'
import { DataTable } from '../../components/table/DataTable'
import { Button } from '../../components/ui/Button'
import { cn } from '../../lib/cn'
import { ErrorBox } from '../../ui/States'
import { fromApiSort, rowLabel, toApiSort, useOverviewColumns } from '../overview/columns'
import { KpiRow } from '../overview/KpiRow'
import { SeriesPagination } from '../overview/SeriesPagination'
import { useSeriesFilters } from './useSeriesFilters'
import { useSeriesList, type SeriesListItem } from './queries'

const PAGE_SIZE = 50

const rowId = (s: SeriesListItem) => s.id

export function OverviewPage() {
  const navigate = useNavigate()
  const has = useHasPermission()
  const { filter, machineId, search, page, set } = useSeriesFilters()
  const sort = useSearch({ from: '/_app/', select: (s) => s.s })
  const { data, isLoading, error, isFetching } = useSeriesList({ filter, machineId, search, page, pageSize: PAGE_SIZE, sort })
  const columns = useOverviewColumns()

  return (
    <div>
      <PageHeader
        title="Přehled sérií"
        subtitle={
          data ? (
            <>
              <span>{data.total} sérií</span>
              {isFetching && !isLoading && <span aria-hidden> · obnovuji…</span>}
            </>
          ) : undefined
        }
        actions={
          <>
            <ViewSwitch current="overview" />
            {has(P.seriesEdit) && (
              <Button icon={Plus} render={<Link to="/series/new" />}>
                Nová série
              </Button>
            )}
          </>
        }
      />
      {data && <KpiRow kpis={data.kpis} active={filter} onFilter={(f) => set({ f })} />}
      <SeriesToolbar counts={data ? { [filter]: data.total } : undefined} />
      {error && (
        <div className="mb-3">
          <ErrorBox error={error} />
        </div>
      )}
      <DataTable
        label="Série"
        columns={columns}
        rows={data?.items ?? []}
        getRowId={rowId}
        rowLabel={rowLabel}
        manualSorting
        sort={fromApiSort(sort)}
        onSortChange={(next) =>
          void navigate({ to: '.', search: (prev: Record<string, unknown>) => ({ ...prev, s: toApiSort(next), p: undefined }) as never, replace: true })
        }
        onOpenRow={(s) => void navigate({ to: '/series/$id', params: { id: String(s.id) } })}
        isRowLate={(s) => s.highlights.hasOverdueStep}
        empty={isLoading ? <SkeletonRows /> : <EmptyState />}
        className={cn('transition-opacity duration-200 ease-(--ease-out) motion-reduce:transition-none', isFetching && !isLoading && 'opacity-70')}
        tableClassName="min-w-[48rem]"
      />
      {data && data.total > 0 && (
        <SeriesPagination page={page} total={data.total} pageSize={PAGE_SIZE} disabled={isFetching} onPageChange={(p) => set({ p })} />
      )}
      <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-caption text-muted">
        <span className="inline-flex items-center gap-1.5">
          <span aria-hidden className="h-3 w-[3px] rounded-full bg-warn" /> série s krokem po termínu
        </span>
        <span>S stažení · K konturace · P plánování · O ověření · V zadání do R&amp;V</span>
      </p>
    </div>
  )
}

function SkeletonRows() {
  return (
    <div role="status" aria-label="Načítám série" className="divide-y divide-line">
      {Array.from({ length: 8 }, (_, i) => (
        <div key={i} className="flex h-14 items-center gap-6 px-3">
          <div className="w-40 space-y-1.5">
            <div className="h-3 w-32 animate-pulse rounded-sm bg-subtle motion-reduce:animate-none" />
            <div className="h-2.5 w-20 animate-pulse rounded-sm bg-subtle motion-reduce:animate-none" />
          </div>
          <div className="h-3 w-44 animate-pulse rounded-sm bg-subtle motion-reduce:animate-none" />
          <div className="flex gap-1">
            {Array.from({ length: 5 }, (_, j) => (
              <div key={j} className="size-6 animate-pulse rounded-sm bg-subtle motion-reduce:animate-none" />
            ))}
          </div>
          <div className="h-3 w-16 animate-pulse rounded-sm bg-subtle motion-reduce:animate-none" />
          <div className="h-3 w-20 animate-pulse rounded-sm bg-subtle motion-reduce:animate-none" />
          <div className="h-3 w-28 animate-pulse rounded-sm bg-subtle motion-reduce:animate-none" />
        </div>
      ))}
    </div>
  )
}

function EmptyState() {
  return (
    <div className="px-6 py-12 text-center">
      <p className="m-0 text-body font-medium text-ink">Žádné série neodpovídají filtru</p>
      <p className="m-0 mt-1 text-small text-muted">Zkuste jiný filtr, přístroj nebo hledaný text.</p>
    </div>
  )
}
