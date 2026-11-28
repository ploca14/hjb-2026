import { createFileRoute } from '@tanstack/react-router'
import { lazy, Suspense } from 'react'
import { RequirePermission } from '../../app/HomePage'
import { P } from '../../app/permissions'

// AI feature (demo-only, AGENTS.md § "AI features"): the widget dashboard loads only when opened.
const DashboardPage = lazy(() =>
  import('../../features/ai/widgets/DashboardPage').then((m) => ({
    default: m.DashboardPage,
  })),
)

export const Route = createFileRoute('/_app/ai/dashboard')({
  component: () => (
    <RequirePermission permission={P.seriesRead}>
      <Suspense fallback={null}>
        <DashboardPage />
      </Suspense>
    </RequirePermission>
  ),
})
