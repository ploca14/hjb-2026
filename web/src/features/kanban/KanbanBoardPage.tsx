import { SeriesToolbar } from '../../components/series/SeriesToolbar'
import { ViewSwitch } from '../../components/series/ViewSwitch'
import { PageHeader } from '../../components/shell/PageHeader'
import { useSeriesFilters } from '../series/useSeriesFilters'
import { useSeriesList } from '../series/queries'
import { SeriesKanban } from './SeriesKanban'

/** Old /kanban page: header + toolbar around the board. The new `/` page (SeriesPage) composes `SeriesKanban` itself. */
export function KanbanBoardPage() {
  const { filter, machineId, search } = useSeriesFilters()
  const { data } = useSeriesList({ filter, machineId, search, pageSize: 500, sort: 'StartDate' })
  return (
    <div className="flex h-[calc(100dvh-6rem)] min-h-[32rem] flex-col md:h-[calc(100dvh-3.5rem)]">
      <PageHeader
        title="Kanban podle kroků"
        subtitle="Přetažením karty do dalšího sloupce dokončíte aktuální krok."
        actions={<ViewSwitch current="kanban" />}
      />
      <SeriesToolbar counts={data ? { [filter]: data.total } : undefined} />
      <SeriesKanban />
    </div>
  )
}
