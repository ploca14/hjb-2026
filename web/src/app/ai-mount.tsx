import { lazy, Suspense } from 'react'
import type { MenuItem } from './menu'
import { P } from './permissions'

// The single place the shell mounts AI UI (demo-only, AGENTS.md § "AI features").
// To ship without AI: delete features/ai, routes/_app/ai.*, this file and its uses in AppShell and SidebarNav.
const AiAssistant = lazy(() => import('../features/ai/AiAssistant'))

export function AiMount() {
  return (
    <Suspense fallback={null}>
      <AiAssistant />
    </Suspense>
  )
}

/** Menu items of AI pages; SidebarNav puts them in front of the core menu. */
export const aiMenu: MenuItem[] = [
  {
    to: '/ai/dashboard',
    label: 'Moje nástěnka',
    permission: P.seriesRead,
    group: 'Moje práce',
  },
]
