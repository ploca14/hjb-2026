import { createFileRoute } from '@tanstack/react-router'
import { RequirePermission } from '../../app/HomePage'
import { P } from '../../app/permissions'
import { DashboardPage } from '../../features/dashboard/DashboardPage'

export const Route = createFileRoute('/_app/dashboard')({
  component: () => (
    <RequirePermission permission={P.dashboardRead}>
      <DashboardPage />
    </RequirePermission>
  ),
})
