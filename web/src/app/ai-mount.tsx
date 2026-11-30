import { lazy, Suspense } from 'react'
import type { MenuItem } from './menu'
import { P } from './permissions'

// The single place the shell mounts AI UI (demo-only, AGENTS.md § "AI features").
// To ship without AI: delete features/ai, routes/_app/ai.*, this file and its uses in AppShell and SidebarNav.
const AiAssistant = lazy(() => import('../features/ai/AiAssistant'))

/**
 * Built with VITE_AI set to anything but 'on' (docker-compose.prod.yml without AI_API_KEY), the app shows no AI at all:
 * no assistant bar, no AI menu items. Unset (dev server, demo compose) = on.
 */
const AI_SHOWN = import.meta.env.VITE_AI === undefined || import.meta.env.VITE_AI === 'on'

export function AiMount() {
  if (!AI_SHOWN) return null
  return (
    <Suspense fallback={null}>
      <AiAssistant />
    </Suspense>
  )
}

/** Menu items of AI pages; SidebarNav puts them in front of the core menu. */
export const aiMenu: MenuItem[] = !AI_SHOWN ? [] : [
  {
    to: '/ai/dashboard',
    label: 'Moje nástěnka',
    permission: P.seriesRead,
    group: 'Moje práce',
  },
]
