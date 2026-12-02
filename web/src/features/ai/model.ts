import { createGoogleGenerativeAI } from '@ai-sdk/google'

/**
 * Gemini through our own gateway (/api/ai/google → generativelanguage.googleapis.com). The backend adds the real
 * key; the browser only ever has this placeholder.
 */
const google = createGoogleGenerativeAI({
  baseURL: `${window.location.origin}/api/ai/google/v1beta`,
  apiKey: 'set-by-backend',
})

/**
 * Every model the assistant uses, in one place, pinned to a concrete version: the `-latest` aliases can move to a
 * different model before the demo (29. 11.). On 28. 11. `gemini-flash-latest` answered with modelVersion
 * gemini-3.8-flash and `gemini-flash-lite-latest` with gemini-3.5-flash-lite (generateContent through /api/ai/google).
 * The widget builder keeps its own model (widgets/widgetModel.ts).
 */
export const MODELS = {
  /**
   * The assistant bar (chat, UI steps, tools). Was gemini-3.8-flash until 2. 12.: on the same 18 assistant turns
   * against the real app gemini-4-hydrogen took 10.1 s per turn (median) instead of 20.0 s, with 3 instead of 11 model
   * calls over 8 s, and got the same 18/18 right. gemini-3.5-flash-lite was 3x faster still but got 5 of 18 wrong
   * (wrong counts, wrong patient); gemini-4-carbon hit the 45 s idle limit. Hydrogen has no `minimal` thinking.
   */
  assistant: 'gemini-4-hydrogen',
  /** Small, quick jobs (the dictation clean-up, with page context). Was gemini-flash-lite-latest. */
  fast: 'gemini-3.5-flash-lite',
  /** Live dictation over the WebSocket relay (LiveRelay.cs allows models/gemini-…). Already a concrete name. */
  live: 'models/gemini-3.5-transcribe-live',
} as const

export const assistantModel = google(MODELS.assistant)

/**
 * Low thinking: ~4 s per call instead of ~10 s on gemini-3.8-flash (measured 28. 11.), still good at UI steps.
 * gemini-4-hydrogen with low: ~3 s per call (median, 2. 12.).
 */
export const assistantProviderOptions = { google: { thinkingConfig: { thinkingLevel: 'low' } } }

/** Small, quick jobs (tidying a dictated transcript): flash-lite answers in ~0.6 s with minimal thinking (28. 11.). */
export const fastModel = google(MODELS.fast)
export const fastProviderOptions = { google: { thinkingConfig: { thinkingLevel: 'minimal' } } }
