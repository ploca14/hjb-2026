import { createFileRoute } from '@tanstack/react-router'
import { RequirePermission } from '../../../app/HomePage'
import { P } from '../../../app/permissions'
import { DeletedSeriesPage } from '../../../features/admin/DeletedSeriesPage'

export const Route = createFileRoute('/_app/admin/deleted-series')({
  component: () => (
    <RequirePermission permission={P.seriesDelete}>
      <DeletedSeriesPage />
    </RequirePermission>
  ),
})
