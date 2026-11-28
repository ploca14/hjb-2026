/**
 * Turns a failed model call into one short Czech sentence for the bar. The gateway (/api/ai/google) passes the
 * provider's status through, so 402 means the AI account is out of credit, 429 too many requests, 5xx the provider
 * or our backend is down. The AI SDK wraps retried calls in a RetryError; the status is on its last error.
 */
export type AiFailure = { kind: 'credit' | 'busy' | 'unavailable' | 'timeout'; message: string }

/** Thrown by the turn's watchdog when the model stops sending anything. */
export class AiTimeoutError extends Error {
  constructor() {
    super('AI model timed out')
    this.name = 'AiTimeoutError'
  }
}

const MESSAGES: Record<AiFailure['kind'], string> = {
  credit: 'Asistentovi došel kredit u poskytovatele AI, teď nemůže odpovídat. Krok udělejte sami, nebo to zkuste později.',
  busy: 'Asistent je teď přetížený (moc požadavků najednou). Zkuste to za chvíli.',
  unavailable: 'Asistent teď není dostupný (síť nebo služba AI). Zkuste to za chvíli.',
  timeout: 'Asistent neodpověděl včas (síť nebo služba AI). Zkuste to za chvíli.',
}

function statusOf(e: unknown, depth = 0): number | undefined {
  if (!e || typeof e !== 'object' || depth > 5) return undefined
  const o = e as { statusCode?: unknown; status?: unknown; lastError?: unknown; cause?: unknown; errors?: unknown }
  if (typeof o.statusCode === 'number') return o.statusCode
  if (typeof o.status === 'number') return o.status
  return statusOf(o.lastError, depth + 1) ?? statusOf(o.cause, depth + 1) ?? (Array.isArray(o.errors) ? statusOf(o.errors.at(-1), depth + 1) : undefined)
}

function isTimeout(e: unknown, depth = 0): boolean {
  if (!e || typeof e !== 'object' || depth > 5) return false
  const o = e as { name?: unknown; lastError?: unknown; cause?: unknown }
  return o instanceof AiTimeoutError || o.name === 'TimeoutError' || isTimeout(o.lastError, depth + 1) || isTimeout(o.cause, depth + 1)
}

export function describeAiError(e: unknown): AiFailure {
  const status = statusOf(e)
  const kind: AiFailure['kind'] = isTimeout(e) ? 'timeout' : status === 402 ? 'credit' : status === 429 ? 'busy' : 'unavailable'
  return { kind, message: MESSAGES[kind] }
}
