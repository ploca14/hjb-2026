import { createFileRoute } from '@tanstack/react-router'
import { RequirePermission } from '../../app/HomePage'
import { P } from '../../app/permissions'
import { StatisticsPage } from '../../features/statistics/StatisticsPage'

// `?podle=lekari`: the dimension (useUrlState in the page), so a view can be shared as a link.
export const Route = createFileRoute('/_app/statistics')({
  component: () => (
    <RequirePermission permission={P.seriesRead}>
      <StatisticsPage />
    </RequirePermission>
  ),
})
