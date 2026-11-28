import type { QueryClient } from '@tanstack/react-query'
import { createRootRouteWithContext, Outlet, type ErrorComponentProps } from '@tanstack/react-router'
import { lazy, Suspense } from 'react'
import { ApiError } from '../app/api'
import { NotFoundPage } from '../app/HomePage'

const Devtools = import.meta.env.DEV ? lazy(() => import('../app/Devtools')) : () => null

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
        <button className="rounded-md bg-action px-4 py-2 font-medium text-on-strong hover:bg-action-hover" onClick={reset}>
          Zkusit znovu
        </button>
      </div>
    </div>
  )
}
