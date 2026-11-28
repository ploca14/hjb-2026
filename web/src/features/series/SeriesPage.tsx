import { useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { Menu, MenuContent, MenuItem, MenuTrigger } from '@ui-sdk/react/menu'
import { Archive, ChartColumn, ChevronDown, Download, RefreshCw } from 'lucide-react'
import { useLayoutEffect, useRef, useState } from 'react'
import { useAppToday } from '../../app/auth'
import { SeriesToolbar } from '../../components/series/SeriesToolbar'
import { ViewSwitch } from '../../components/series/ViewSwitch'
import { PageHeader } from '../../components/shell/PageHeader'
import { Button, buttonClass } from '../../components/ui/Button'
import { ButtonLink } from '../../components/ui/ButtonLink'
import { Tooltip } from '../../components/ui/Tooltip'
import { cn } from '../../lib/cn'
import { useListFilters, useVisibleSeries } from '../classic/columnFilters'
import { SeriesTable } from '../classic/SeriesTable'
import { menuContent, menuItem } from '../detail/shared'
import { useSeriesCsvExport, useSeriesTableQuery } from '../classic/useSeriesTable'
import { SeriesKanban } from '../kanban/SeriesKanban'
import { NewSeriesButton, NewSeriesDialog } from '../intake-manual/NewSeriesDialog'
import { KpiRow } from '../overview/KpiRow'
import { useActiveSeriesTotal } from '../overview/useSeriesCounts'
import { activeSeries, formatLongDate } from '../../ui/format'
import { QuickCounts } from './QuickCounts'
import { useSeriesFilter } from './useSeriesFilters'
import { useSeriesView } from './views'

/**
 * The content's last height with data, held while a view or filter loads so the page doesn't collapse and jump back.
 * Written straight to the element's style: a resize (every row, every card) costs no React render.
 */
function useReservedHeight(loading: boolean) {
  const ref = useRef<HTMLDivElement>(null)
  const last = useRef(0)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    if (loading) {
      if (last.current) el.style.minHeight = `${last.current}px`
      return
    }
    el.style.minHeight = ''
    const observer = new ResizeObserver(([entry]) => {
      last.current = Math.round(entry.borderBoxSize[0]?.blockSize ?? 0)
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [loading])
  return ref
}

/** Přehled sérií: one page, two views of the same filtered series (Tabulka | Kanban, ?v=). The page is the only vertical scroller. */
export function SeriesPage() {
  const view = useSeriesView()
  const today = useAppToday()
  const filter = useSeriesFilter()
  // The table and the board ask for the same list (same query key), so switching views doesn't load anything.
  const { data, isFetching, isLoading, isPlaceholderData } = useSeriesTableQuery()
  const exportCsv = useSeriesCsvExport()
  const activeTotal = useActiveSeriesTotal()
  const visible = useVisibleSeries(data?.items)
  const { active: clientFiltered } = useListFilters()
  const qc = useQueryClient()
  // „Obnovit“: the list, the chip counts and the KPIs are all under ['series'].
  const refresh = () => void qc.invalidateQueries({ queryKey: ['series'] })
  const refreshing = isFetching && !isLoading
  const kanban = view === 'kanban'
  const content = useReservedHeight(isLoading)
  // Only a switch fades the new view in; the first render of the page doesn't.
  const [shownView, setShownView] = useState(view)
  const [switched, setSwitched] = useState(false)
  if (view !== shownView) {
    setShownView(view)
    setSwitched(true)
  }

  return (
    <div className="flex flex-col">
      <PageHeader
        title="Přehled sérií"
        subtitle={
          <>
            <span>{formatLongDate(today)}</span>
            {activeTotal != null && <span> · {activeSeries(activeTotal)}</span>}
            {kanban && <span> · přetažením karty do dalšího sloupce dokončíte aktuální krok</span>}
            {refreshing && <span aria-hidden> · obnovuji…</span>}
          </>
        }
        actions={
          <>
            <StatisticsMenu />
            {/* TODO(archive): switch to the Archiv pacientů page (`to="/archive"`) once that route is merged; until then the Archiv filter. */}
            <ButtonLink to="/" search={{ f: 'Archived' }} variant="ghost" icon={Archive}>
              Archiv pacientů
            </ButtonLink>
            <Tooltip
              interactive
              aria-label="Obnovit seznam"
              content={refreshing ? 'Obnovuji seznam…' : 'Obnovit seznam'}
              onClick={refresh}
              aria-busy={refreshing || undefined}
              className={cn(buttonClass({ variant: 'secondary' }), 'w-10 px-0')}
            >
              <RefreshCw aria-hidden size={18} className={cn(refreshing && 'animate-spin motion-reduce:animate-none')} />
            </Tooltip>
            {/* Shown on the board too (Figma), so nothing in the header moves when the view changes. */}
            <Button variant="secondary" icon={Download} onClick={exportCsv.run}>
              Export CSV
            </Button>
            <NewSeriesButton />
          </>
        }
      />
      <NewSeriesDialog />
      <KpiRow kpis={data?.kpis} />
      <QuickCounts items={data && !isPlaceholderData ? data.items : undefined} />
      {/* While a new filter loads, data is still the previous filter's list: don't lend its total to the new chip. */}
      <SeriesToolbar
        counts={data && !isPlaceholderData ? { [filter]: data.total } : undefined}
        shown={data && !isPlaceholderData && clientFiltered ? visible.length : undefined}
        // Next to the list it switches (Milan, 28. 11.), not in the page header.
        aside={<ViewSwitch caption={false} />}
      />
      <div ref={content}>
        <div
          key={view}
          className={cn(switched && 'transition-opacity duration-[120ms] ease-(--ease-out) starting:opacity-0 motion-reduce:transition-none')}
        >
          {kanban ? <SeriesKanban /> : <SeriesTable />}
        </div>
      </div>
    </div>
  )
}

/** Statistika → Přístroje / Lokality: the statistics page opened on that dimension (?podle=). */
function StatisticsMenu() {
  const navigate = useNavigate()
  const open = (podle: 'pristroje' | 'lokality') => void navigate({ to: '/statistics', search: { podle } as never })
  return (
    <Menu>
      <MenuTrigger className={cn(buttonClass({ variant: 'ghost' }), 'group')}>
        <ChartColumn aria-hidden size={18} className="shrink-0" />
        Statistika
        <ChevronDown aria-hidden size={16} className="text-muted transition-[rotate] duration-200 ease-out group-data-open:rotate-180 motion-reduce:transition-none" />
      </MenuTrigger>
      <MenuContent sideOffset={4} align="end" className={menuContent}>
        <MenuItem value="pristroje" onSelect={() => open('pristroje')} className={menuItem}>
          Statistika – přístroje
        </MenuItem>
        <MenuItem value="lokality" onSelect={() => open('lokality')} className={menuItem}>
          Statistika – lokality
        </MenuItem>
      </MenuContent>
    </Menu>
  )
}
