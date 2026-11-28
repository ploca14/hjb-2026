import { createGoogleGenerativeAI } from '@ai-sdk/google'

/**
 * Gemini through our own gateway (/api/ai/google → generativelanguage.googleapis.com). The backend adds the real
 * key; the browser only ever has this placeholder.
 */
const google = createGoogleGenerativeAI({
  baseURL: `${window.location.origin}/api/ai/google/v1beta`,
  apiKey: 'set-by-backend',
})

export const assistantModel = google('gemini-flash-latest')

/** Low thinking: ~4 s per call instead of ~10 s on gemini-3.8-flash (measured 28. 11.), still good at UI steps. */
export const assistantProviderOptions = { google: { thinkingConfig: { thinkingLevel: 'low' } } }
