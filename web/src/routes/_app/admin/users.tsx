import { createFileRoute } from '@tanstack/react-router'
import { RequirePermission } from '../../../app/HomePage'
import { P } from '../../../app/permissions'
import { UsersPage } from '../../../features/admin/UsersPage'

export const Route = createFileRoute('/_app/admin/users')({
  component: () => (
    <RequirePermission permission={P.usersManage}>
      <UsersPage />
    </RequirePermission>
  ),
})
