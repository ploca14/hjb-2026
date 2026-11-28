/**
 * Turns a failed model call into a short Czech title and one detail line for the bar's notice. The gateway (/api/ai/google) passes the
 * provider's status through, so 402 means the AI account is out of credit, 429 with RESOURCE_EXHAUSTED / "quota" a
 * used-up request quota (the free tier's daily limit), any other 429 too many requests at once, 5xx the provider or
 * our backend is down. The AI SDK wraps retried calls in a RetryError; the status is on its last error.
 */
export type AiFailure = {
  kind: 'credit' | 'quota' | 'busy' | 'unavailable' | 'timeout'
  /** Short bold line of the notice in the bar. */
  title: string
  /** One muted line under it: why and what to do. */
  detail: string
  /** Both as one sentence (logs, places without a notice). */
  message: string
}

/** Thrown by the turn's watchdog when the model stops sending anything. */
export class AiTimeoutError extends Error {
  constructor() {
    super('AI model timed out')
    this.name = 'AiTimeoutError'
  }
}

const MESSAGES: Record<AiFailure['kind'], { title: string; detail: string }> = {
  credit: { title: 'Došel kredit AI', detail: 'Krok udělejte sami, nebo to zkuste později.' },
  quota: { title: 'Vyčerpaný limit AI', detail: 'Krok udělejte sami, nebo to zkuste později.' },
  busy: { title: 'Asistent je přetížený', detail: 'Moc požadavků najednou. Zkuste to za chvíli.' },
  unavailable: { title: 'Asistent není dostupný', detail: 'Síť nebo služba AI neodpovídá. Zkuste to za chvíli.' },
  timeout: { title: 'Asistent neodpověděl včas', detail: 'Síť nebo služba AI neodpovídá. Zkuste to za chvíli.' },
}

function statusOf(e: unknown, depth = 0): number | undefined {
  if (!e || typeof e !== 'object' || depth > 5) return undefined
  const o = e as { statusCode?: unknown; status?: unknown; lastError?: unknown; cause?: unknown; errors?: unknown }
  if (typeof o.statusCode === 'number') return o.statusCode
  if (typeof o.status === 'number') return o.status
  return statusOf(o.lastError, depth + 1) ?? statusOf(o.cause, depth + 1) ?? (Array.isArray(o.errors) ? statusOf(o.errors.at(-1), depth + 1) : undefined)
}

/** Everything the error says about itself: messages and response bodies down the wrap chain. */
function textOf(e: unknown, depth = 0): string {
  if (!e || typeof e !== 'object' || depth > 5) return ''
  const o = e as { message?: unknown; responseBody?: unknown; lastError?: unknown; cause?: unknown }
  return [o.message, o.responseBody].filter((x) => typeof x === 'string').join(' ') + ' ' + textOf(o.lastError, depth + 1) + ' ' + textOf(o.cause, depth + 1)
}

function isTimeout(e: unknown, depth = 0): boolean {
  if (!e || typeof e !== 'object' || depth > 5) return false
  const o = e as { name?: unknown; lastError?: unknown; cause?: unknown }
  return o instanceof AiTimeoutError || o.name === 'TimeoutError' || isTimeout(o.lastError, depth + 1) || isTimeout(o.cause, depth + 1)
}

export function describeAiError(e: unknown): AiFailure {
  const status = statusOf(e)
  const quota = status === 429 && /RESOURCE_EXHAUSTED|quota/i.test(textOf(e))
  const kind: AiFailure['kind'] = isTimeout(e) ? 'timeout' : status === 402 ? 'credit' : quota ? 'quota' : status === 429 ? 'busy' : 'unavailable'
  const { title, detail } = MESSAGES[kind]
  return { kind, title, detail, message: `${title}. ${detail}` }
}
