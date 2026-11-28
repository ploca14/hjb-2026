import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { RouterProvider } from 'react-router'
import { router } from './app/router'
import './index.css'

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false } },
})

async function enableMocks() {
  // Dev only; the production build drops this branch (import.meta.env.DEV is false), so no MSW code ships.
  const mode = import.meta.env.VITE_MOCKS
  if (import.meta.env.DEV && mode && mode !== '0') {
    const { startMocks } = await import('./mocks/browser')
    await startMocks(mode)
  }
}

enableMocks().then(() =>
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </StrictMode>,
  ),
)
