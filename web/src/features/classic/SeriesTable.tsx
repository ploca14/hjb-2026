import { useRef, useState } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { ChevronsDownUp, ChevronsUpDown } from 'lucide-react'
import { DataTable } from '../../components/table/DataTable'
import { Button } from '../../components/ui/Button'
import { Pagination } from '../../components/ui/Pagination'
import { ErrorBox } from '../../ui/States'
import type { SeriesListItem } from '../series/queries'
import { ColumnFilterMenu } from './ColumnFilterMenu'
import { useVisibleSeries } from './columnFilters'
import { ColumnMenu } from './ColumnMenu'
import { SERIES_COLUMNS, seriesRowId, seriesRowLabel } from './columns'
import { SeriesCourses } from './SeriesCourses'
import { useColumnVisibility } from './useColumnVisibility'
import { PAGE_SIZE, useSeriesPage, useSeriesTableQuery, useTableSort } from './useSeriesTable'

/**
 * Přehled sérií as a table: the Access main screen's columns, step strip, late edge and „Chybí“ pills.
 * Body only; the page puts the header, KPIs and SeriesToolbar above it. 50 rows a page (?p=), sorted over all rows.
 */
export function SeriesTable() {
  const navigate = useNavigate()
  const { data, isLoading, isFetching, error } = useSeriesTableQuery()
  const visibility = useColumnVisibility(SERIES_COLUMNS)
  const [sort, setSort] = useTableSort()
  const [expanded, setExpanded] = useState<string[]>([])
  // Column filters and the quick counts' filter narrow the loaded rows before sorting and paging.
  const visibleRows = useVisibleSeries(data?.items)
  const paged = useSeriesPage(visibleRows, visibility.visible, sort)
  const rows = paged.rows
  const top = useRef<HTMLDivElement>(null)
  const allOpen = rows.length > 0 && rows.every((s) => expanded.includes(String(s.id)))
  const refetching = isFetching && !isLoading

  // The count and „obnovuji…“ are in the page header; the card's own bar holds the legend and table controls.
  const toolbar = (
    <div className="flex h-11 items-center gap-2 border-b border-line pr-1.5 pl-3">
      <p className="m-0 flex min-w-0 flex-1 items-center gap-x-3 overflow-hidden text-caption whitespace-nowrap text-muted">
        {data && data.total > data.items.length && (
          <span className="font-medium text-ink">
            Načteno prvních {data.items.length} z {data.total}, zužte filtr
          </span>
        )}
        <span className="inline-flex items-center gap-1.5">
          <span aria-hidden className="h-3 w-[3px] rounded-full bg-warn" /> krok po termínu
        </span>
        <span className="truncate" title="S stažení · K konturace · P plánování · O ověření · V zadání do R&V">
          S stažení · K konturace · P plánování · O ověření · V zadání do R&amp;V
        </span>
      </p>
      <Button
        variant="ghost"
        size="sm"
        icon={allOpen ? ChevronsDownUp : ChevronsUpDown}
        disabled={rows.length === 0}
        onClick={() => setExpanded(allOpen ? [] : rows.map((s) => String(s.id)))}
      >
        {allOpen ? 'Sbalit kurzy' : 'Rozbalit kurzy'}
      </Button>
      <ColumnFilterMenu columns={SERIES_COLUMNS} />
      <ColumnMenu columns={SERIES_COLUMNS} visibility={visibility} />
    </div>
  )

  const goTo = (p: number) => {
    paged.setPage(p)
    // From the pager under the table, bring the new page's first row into view; the header row is sticky.
    const box = top.current
    if (box && box.getBoundingClientRect().top < 0) box.scrollIntoView({ block: 'start' })
  }

  return (
    <div ref={top} className="scroll-mt-4">
      {error && (
        <div className="mb-3">
          <ErrorBox error={error} />
        </div>
      )}
      <DataTable<SeriesListItem>
        label="Série"
        toolbar={toolbar}
        columns={visibility.visible}
        rows={rows}
        getRowId={seriesRowId}
        rowLabel={seriesRowLabel}
        sort={sort}
        onSortChange={(next) => setSort(next)}
        manualSorting
        selectable
        openOnClick
        onOpenRow={(s) => void navigate({ to: '/series/$id', params: { id: String(s.id) } })}
        rowHref={(s) => `/series/${s.id}`}
        renderExpanded={(s) => <SeriesCourses s={s} />}
        expandLabel={(_s, open) => (open ? 'Skrýt kurzy' : 'Zobrazit kurzy')}
        expanded={expanded}
        onExpandedChange={setExpanded}
        isRowLate={(s) => s.highlights.hasOverdueStep}
        loading={isLoading}
        busy={refetching}
        empty={<EmptyState />}
        density="compact"
        layout="fixed"
        stickyColumns={2}
        minAutoWidth={56}
        footer={
          data && data.items.length > 0 ? (
            <Pagination
          label="Stránky sérií"
          page={paged.page}
          total={paged.total}
          pageSize={PAGE_SIZE}
          onPageChange={goTo}
          info={
            <>
              {paged.from}–{paged.to} z {paged.total} sérií
            </>
          }
          
        />
          ) : undefined
        }
      />

    </div>
  )
}

function EmptyState() {
  return (
    <div className="px-6 py-12 text-center">
      <p className="m-0 text-body font-medium text-ink">Žádné série neodpovídají filtru</p>
      <p className="m-0 mt-1 text-small text-muted">Zkuste jiný filtr, přístroj, hledaný text nebo filtr sloupců.</p>
    </div>
  )
}
