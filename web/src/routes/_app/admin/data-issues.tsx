import { createFileRoute } from '@tanstack/react-router'
import { RequirePermission } from '../../../app/HomePage'
import { P } from '../../../app/permissions'
import { DataIssuesPage } from '../../../features/admin/DataIssuesPage'

export const Route = createFileRoute('/_app/admin/data-issues')({
  component: () => (
    <RequirePermission permission={P.dataIssuesManage}>
      <DataIssuesPage />
    </RequirePermission>
  ),
})
