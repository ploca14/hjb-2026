import { createFileRoute, Navigate } from '@tanstack/react-router'
import { lazy, Suspense } from 'react'
import { RequirePermission } from '../../app/HomePage'
import { P } from '../../app/permissions'

// Same rule as app/ai-mount.tsx: a build with VITE_AI off has no AI pages.
const AI_SHOWN = import.meta.env.VITE_AI === undefined || import.meta.env.VITE_AI === 'on'

// AI feature (demo-only, AGENTS.md § "AI features"): the widget dashboard loads only when opened.
const DashboardPage = lazy(() =>
  import('../../features/ai/widgets/DashboardPage').then((m) => ({
    default: m.DashboardPage,
  })),
)

export const Route = createFileRoute('/_app/ai/dashboard')({
  component: () =>
    AI_SHOWN ? (
      <RequirePermission permission={P.seriesRead}>
        <Suspense fallback={null}>
          <DashboardPage />
        </Suspense>
      </RequirePermission>
    ) : (
      <Navigate to="/" replace />
    ),
})
