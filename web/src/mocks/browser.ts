/**
 * MSW browser worker. Dev only: started from main.tsx when VITE_MOCKS is "1" (everything mocked) or "hybrid"
 * (real backend first; falls back to the mock only when the real endpoint answers 501 Not Implemented).
 */
import { bypass, http, passthrough } from 'msw'
import { setupWorker } from 'msw/browser'
import { handlers } from './handlers'

export async function startMocks(mode: string) {
  const hybrid = http.all('/api/*', async ({ request }) => {
    try {
      const res = await fetch(bypass(request))
      if (res.status !== 501) return res
    } catch {
      /* backend down → mock */
    }
    return undefined
  })
  const worker = setupWorker(...(mode === 'hybrid' ? [hybrid] : []), ...handlers, http.all('*', () => passthrough()))
  await worker.start({ onUnhandledRequest: 'bypass', quiet: true })
  console.info(`[RT-CareFlow] API mocks on (${mode === 'hybrid' ? 'real backend first, mock on 501' : 'all mocked'})`)
}
