import { createFileRoute } from '@tanstack/react-router'
import { RequirePermission } from '../../app/HomePage'
import { P } from '../../app/permissions'
import { SeriesDetailPage } from '../../features/detail/SeriesDetailPage'

export const Route = createFileRoute('/_app/series/$id')({
  component: () => (
    <RequirePermission permission={P.seriesRead}>
      <SeriesDetailPage />
    </RequirePermission>
  ),
})
