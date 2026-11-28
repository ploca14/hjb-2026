import { createFileRoute } from '@tanstack/react-router'
import { RequirePermission } from '../../app/HomePage'
import { P } from '../../app/permissions'
import { NewSeriesPage } from '../../features/intake-manual/NewSeriesPage'

export const Route = createFileRoute('/_app/series/new')({
  component: () => (
    <RequirePermission permission={P.seriesEdit}>
      <NewSeriesPage />
    </RequirePermission>
  ),
})
