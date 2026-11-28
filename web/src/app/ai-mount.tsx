import { lazy, Suspense } from 'react'

// The single place the shell mounts AI UI (demo-only, AGENTS.md § "AI features").
// To ship without AI: delete features/ai, this file and its one use in AppShell.
const AiAssistant = lazy(() => import('../features/ai/AiAssistant'))

export function AiMount() {
  return (
    <Suspense fallback={null}>
      <AiAssistant />
    </Suspense>
  )
}
