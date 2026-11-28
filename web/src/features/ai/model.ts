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

/** Small, quick jobs (tidying a dictated transcript): flash-lite answers in ~0.6 s with minimal thinking (28. 11.). */
export const fastModel = google('gemini-flash-lite-latest')
export const fastProviderOptions = { google: { thinkingConfig: { thinkingLevel: 'minimal' } } }
