import { createFileRoute } from '@tanstack/react-router'
import { RequirePermission } from '../../../app/HomePage'
import { P } from '../../../app/permissions'
import { RolesPage } from '../../../features/admin/RolesPage'

export const Route = createFileRoute('/_app/admin/roles')({
  component: () => (
    <RequirePermission permission={P.rolesManage}>
      <RolesPage />
    </RequirePermission>
  ),
})
