import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'
import { RequirePermission } from '../../app/HomePage'
import { P } from '../../app/permissions'
import { DashboardPage } from '../../features/dashboard/DashboardPage'

export const Route = createFileRoute('/_app/dashboard')({
  // `?den=2026-12-04&ukazatel=newSetups`: the day and the indicator tab, so a view can be shared as a link.
  validateSearch: z.object({
    den: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .optional()
      .catch(undefined),
    ukazatel: z.string().min(1).optional().catch(undefined),
  }),
  component: () => (
    <RequirePermission permission={P.dashboardRead}>
      <DashboardPage />
    </RequirePermission>
  ),
})
