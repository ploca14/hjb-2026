import type { QueryClient } from '@tanstack/react-query'
import { createRootRouteWithContext, Outlet, type ErrorComponentProps } from '@tanstack/react-router'
import { Button } from '../components/ui/Button'
import { lazy, Suspense } from 'react'
import { ApiError } from '../app/api'
import { NotFoundPage } from '../app/HomePage'

// Hidden by default (Milan, 28. 11.: the floating button got in the way in demos); start Vite with VITE_QUERY_DEVTOOLS=1 to get it.
const Devtools =
  import.meta.env.DEV && import.meta.env.VITE_QUERY_DEVTOOLS === '1' ? lazy(() => import('../app/Devtools')) : () => null

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  component: () => (
    <>
      <Outlet />
      <Suspense>
        <Devtools />
      </Suspense>
    </>
  ),
  notFoundComponent: NotFoundPage,
  errorComponent: RootError,
})

function RootError({ error, reset }: ErrorComponentProps) {
  const down = error instanceof ApiError && error.status >= 500
  return (
    <div className="flex min-h-full items-center justify-center p-6">
      <div className="max-w-md rounded-lg border border-line bg-surface p-6 shadow-card">
        <h1 className="mb-1 text-h2 font-semibold">{down ? 'Server neodpovídá' : 'Něco se pokazilo'}</h1>
        <p className="mb-4 text-muted">{down ? 'Backend se možná ještě spouští. Zkuste to za chvíli znovu.' : String((error as Error)?.message ?? error)}</p>
        <Button onClick={reset}>Zkusit znovu</Button>
      </div>
    </div>
  )
}
