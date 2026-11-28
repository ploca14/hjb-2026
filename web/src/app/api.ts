import createClient from 'openapi-fetch'
import createQueryClient from 'openapi-react-query'
import type { components, paths } from '../api/schema'
import { writeGate } from './writeGate'

/** The one API client. Same-origin: the auth cookie is sent automatically. */
export const api = createClient<paths>({ baseUrl: '' })
// Every write passes the write gate first; with no policy registered it lets everything through (writeGate.ts).
api.use(writeGate)

// Who to tell when a request answers 401 (the session expired); `main.tsx` registers the redirect to the login page.
// Done here rather than in the query cache, because `$api` hooks don't throw for a 401 with an empty body.
// Sign-in and „who am I“ are exempt: their 401 is the normal signed-out answer.
let unauthorized: (() => void) | null = null
export function onUnauthorized(handler: () => void) {
  unauthorized = handler
}
const AUTH_ANSWERS = /^\/api\/auth\/(me|login|logout)$/
api.use({
  onResponse({ request, response }) {
    if (response.status === 401 && !AUTH_ANSWERS.test(new URL(request.url, window.location.origin).pathname)) unauthorized?.()
    return undefined
  },
})

export type Schemas = components['schemas']

/** Throws on error responses so TanStack Query sees them as errors. */
export async function unwrap<T>(
  promise: Promise<{ data?: T; error?: unknown; response: Response }>,
): Promise<T> {
  const { data, error, response } = await promise
  if (!response.ok) {
    const detail = (error as { title?: string; detail?: string } | undefined) ?? {}
    throw new ApiError(response.status, detail.title ?? response.statusText, detail.detail)
  }
  return data as T
}

export class ApiError extends Error {
  status: number
  detail?: string
  constructor(status: number, title: string, detail?: string) {
    super(title)
    this.status = status
    this.detail = detail
  }
}

/**
 * Typed TanStack Query hooks straight from the OpenAPI schema (openapi-react-query), e.g.
 * `$api.useQuery('get', '/api/series', { params: { query: { filter } } })`,
 * `$api.useMutation('post', '/api/series/{id}/steps/{step}/complete')`,
 * `$api.queryOptions(...)` for route loaders. Prefer these in new code.
 */
export const $api = createQueryClient(api)
