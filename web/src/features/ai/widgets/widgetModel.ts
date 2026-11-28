import { createGoogleGenerativeAI } from '@ai-sdk/google'

/**
 * The widget builder's own model, apart from the assistant's (`../model.ts`, which the WebMCP assistant uses and which
 * stays as it is). Same gateway: /api/ai/google adds the key on the backend.
 *
 * Gemini 4 Hydrogen, from the spike of 28. 11. (same four requests: chart, table, list, numbers; two at a time):
 * Hydrogen 4/4 in 16–57 s (avg 31 s) and the most exact counts; gemini-pro-latest 4/4 in 21–40 s (avg 28 s);
 * gemini-4-neon 4/4 but twice as slow (51–88 s); gemini-flash-latest 4/4 in 37–67 s, more retries and once a wrong
 * number in its reply. Change it here to compare again. (Those times are from the old five-tool loop; with try_widget and
 * low thinking Hydrogen builds the same four in 7–17 s, avg 9 s, see generate.ts.)
 */
const google = createGoogleGenerativeAI({
  baseURL: `${window.location.origin}/api/ai/google/v1beta`,
  apiKey: 'set-by-backend',
})

export const widgetModel = google('gemini-4-hydrogen')
