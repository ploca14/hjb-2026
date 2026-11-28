import '@fontsource-variable/figtree'
import './index.css'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider } from '@tanstack/react-router'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { ApiError, onUnauthorized } from './app/api'
import { meQuery } from './app/auth'
import { createAppRouter } from './router'

const queryClient = new QueryClient({
  defaultOptions: {
    // A 401 won't get better on a second try; the session-expired handler below takes over.
    queries: { retry: (count, e) => !(e instanceof ApiError && e.status === 401) && count < 1, refetchOnWindowFocus: false },
  },
})
const router = createAppRouter(queryClient)

// The session expired (or was revoked) while a page was open: forget the user and go to the login page, which brings
// them back here after signing in (the same `?redirect=` the `_app` guard uses). Several requests failing at once
// lead to one redirect; on the login page itself nothing happens (a wrong password is a 401 too).
let redirecting = false
onUnauthorized(() => {
  queryClient.setQueryData(meQuery.queryKey, null)
  const { pathname, href } = router.state.location
  if (redirecting || pathname === '/login') return
  redirecting = true
  void router
    .navigate({ to: '/login', search: { redirect: href === '/' ? undefined : href }, replace: true })
    .finally(() => {
      redirecting = false
      // Another user may sign in next: drop everything the expired session loaded.
      queryClient.removeQueries({ predicate: (q) => q.queryKey[0] !== meQuery.queryKey[0] })
    })
})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>,
)
