import type { Middleware } from 'openapi-fetch'

/**
 * A generic last check before a write leaves the browser. Every core save goes through the one API client
 * (`api.ts`), so a policy registered here sees every POST/PUT/PATCH/DELETE except sign-in (`/api/auth/*`) and the
 * AI gateway (`/api/ai/*`). With no policy registered nothing changes.
 *
 * A policy answers `true` (send) or a short reason (block). A blocked write never reaches the server: the client
 * answers it itself with 423 Locked and the reason as the problem detail, so every caller's error handling
 * (`unwrap` → `ApiError`, toasts) works as for any other refusal.
 */
export type WritePolicy = (request: Request) => true | string

/** Status of a write a policy blocked (423 Locked). */
export const BLOCKED_BY_POLICY = 423

const policies = new Set<WritePolicy>()

/** Adds a policy; returns the function that removes it. */
export function registerWritePolicy(policy: WritePolicy): () => void {
  policies.add(policy)
  return () => {
    policies.delete(policy)
  }
}

const WRITES = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])
const EXEMPT = /^\/api\/(auth|ai)(\/|$)/

/** Why this request may not go out, or null when it may (no policy, a read, or an exempt path). */
export function writeBlockedReason(request: Request): string | null {
  if (!policies.size || !WRITES.has(request.method.toUpperCase())) return null
  if (EXEMPT.test(new URL(request.url, window.location.origin).pathname)) return null
  for (const policy of policies) {
    let verdict: true | string
    try {
      verdict = policy(request)
    } catch {
      verdict = 'Uložení bylo zablokováno.' // a broken policy fails closed
    }
    if (verdict !== true) return verdict
  }
  return null
}

/** The openapi-fetch middleware `api.ts` installs. */
export const writeGate: Middleware = {
  onRequest({ request }) {
    const reason = writeBlockedReason(request)
    if (reason === null) return undefined
    return new Response(JSON.stringify({ status: BLOCKED_BY_POLICY, title: 'Uložení zablokováno', detail: reason }), {
      status: BLOCKED_BY_POLICY,
      statusText: 'Locked',
      headers: { 'Content-Type': 'application/problem+json' },
    })
  },
}
