import { generateText, hasToolCall, stepCountIs, tool, type LanguageModel } from 'ai'
import { z } from 'zod'
import { widgetModel } from './widgetModel'
import { widgetApi, type SaveWidget } from './api'
import { systemInstruction } from './prompt'

/** One line of the trace. Repeated attempts of the same action stay one line with a count. */
export type Progress = {
  label: string
  status: 'running' | 'done' | 'error'
  detail?: string
  count: number
}

/** The phases of a build, in order; the pill shows which one runs. */
export const STEPS = ['Navrhuji dotaz a zobrazení', 'Zkouším na datech', 'Dokončuji'] as const
const [DESIGN, TRY, FINISH] = STEPS

/** What Gemini built: the widget to save, its HTML, and for the chat a short reply and follow-up changes to offer. */
export type BuiltWidget = Omit<SaveWidget, 'prompt'>
export type GenerateResult =
  | { ok: true; widget: BuiltWidget; html: string; reply: string; suggestions: string[] }
  | { ok: false; reason: string; alternatives: string[] }

/** A change to a widget already built in this conversation. */
export type Previous = { requests: string[]; widget: BuiltWidget }

/**
 * Gemini's thinking level. Low is the default: on the four sample requests (28. 11. evening) low and high returned the
 * same numbers, low in 9–10 s on average, high in 16 s.
 */
export type Thinking = 'low' | 'medium' | 'high'

const short = (list: string[] | undefined) =>
  (list ?? [])
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && s.length <= 60)
    .slice(0, 3)

/** The user message: a new request, or the previous widget plus the change. */
function userPrompt(request: string, previous?: Previous): string {
  if (!previous) return request
  const w = previous.widget
  return [
    `Dosavadní zadání: ${previous.requests.join(' → ')}`,
    '',
    'Současný widget, který uživatel vidí v náhledu:',
    `Název: ${w.title}`,
    `Vysvětlení: ${w.explanation}`,
    `SQL:\n${w.sql}`,
    `Šablona:\n${w.template}`,
    '',
    `Uživatel chce tuhle změnu: ${request}`,
    'Uprav widget podle změny a zbytek nech, jak je. Změněný widget znovu vyzkoušej v try_widget.',
  ].join('\n')
}

let schemaCache: Promise<string> | null = null
const schema = () => (schemaCache ??= widgetApi.schema().catch((e) => ((schemaCache = null), Promise.reject(e))))

/** Loads the description of the data ahead of the first request (the builder calls it when it opens). */
export function prefetchSchema() {
  schema().catch(() => {})
}

const thinking = (level: Thinking) => ({ google: { thinkingConfig: { thinkingLevel: level } } })

/**
 * Runs the widget builder in the browser, like the assistant: Gemini through our gateway and three tools.
 * try_widget runs the SQL and renders the template on the backend in one call, so a good first try costs two model
 * calls: the widget, then a short reply (submit_widget, without execute, ends the loop). The widget is what passed
 * try_widget; `onPreview` shows it while Gemini still writes the reply. The backend checks it again on save.
 */
export async function generateWidget(
  request: string,
  opts: {
    signal?: AbortSignal
    onProgress?: (p: Progress[]) => void
    /** A widget that passed try_widget, before the reply is written. */
    onPreview?: (preview: { widget: BuiltWidget; html: string }) => void
    previous?: Previous
    model?: LanguageModel
    thinking?: Thinking
  },
): Promise<GenerateResult> {
  const steps: Progress[] = []
  const emit = () => opts.onProgress?.(steps.map((x) => ({ ...x })))
  const push = (label: string) => {
    const prev = steps.at(-1)
    if (prev?.label === label) Object.assign(prev, { status: 'running', detail: undefined, count: prev.count + 1 })
    else steps.push({ label, status: 'running', count: 1 })
    emit()
  }
  const finish = (status: Progress['status'], detail?: string) => {
    const last = steps.at(-1)
    if (last) Object.assign(last, { status, detail })
    emit()
  }

  // An object, not lets: TypeScript can't see the tools assign it and would narrow a let to its initial value.
  const last: { good: { widget: BuiltWidget; html: string } | null; goodTries: number } = { good: null, goodTries: 0 }

  const tools = {
    try_widget: tool({
      description:
        'Vyzkouší widget: spustí SELECT nad pohledy widgets.* a vykreslí jeho řádky Scriban šablonou (a jednou bez řádků). ' +
        'Vrátí sloupce, počet řádků, až 5 ukázkových řádků, nebo chybu dotazu či šablony.',
      inputSchema: z.object({
        title: z.string().describe('Krátký český název, max. 60 znaků'),
        explanation: z.string().describe('Jedna česká věta: co se počítá (jednotka) a které záznamy'),
        sql: z.string().describe('Jeden T-SQL SELECT nad pohledy widgets.*'),
        template: z.string().describe('Scriban šablona, která vykreslí rows'),
      }),
      execute: async ({ title, explanation, sql, template }) => {
        finish('done')
        push(TRY)
        const { html, ...r } = await widgetApi.try(sql, template, opts.signal)
        if (r.ok && html != null) {
          const widget = { title: (title.trim() || request).slice(0, 60), explanation: explanation.trim(), sql, template }
          last.good = { widget, html }
          last.goodTries++
          finish('done', `${r.rowCount} řádků`)
          opts.onPreview?.(last.good)
          push(FINISH)
        } else {
          finish('error', r.error ?? undefined)
          push(DESIGN)
        }
        // The model needs the data and the error, not the HTML back.
        return r
      },
    }),
    submit_widget: tool({
      description: 'Odevzdá widget, který naposledy prošel try_widget.',
      inputSchema: z.object({
        reply: z
          .string()
          .describe('Jedna až dvě krátké české věty pro uživatele: co widget ukazuje a nejdůležitější číslo z dat. Bez „Hotovo“.'),
        suggestions: z
          .array(z.string())
          .describe('2–3 krátké české úpravy, které by mohl chtít (max. 30 znaků), např. „Jako tabulka“, „Jen LU1“, „Přidej příští týden“'),
      }),
    }),
    cannot_build: tool({
      description: 'Ukončí práci, když požadavek nejde z dostupných dat splnit.',
      inputSchema: z.object({
        reason: z.string().describe('Jedna až dvě české věty: proč to z dat nejde'),
        alternatives: z
          .array(z.string())
          .describe('2–3 krátká česká zadání podobných widgetů, které z dat jdou (max. 40 znaků)'),
      }),
    }),
  }

  push(DESIGN)
  const system = systemInstruction(await schema())
  const level = opts.thinking ?? 'low'

  const result = await generateText({
    model: opts.model ?? widgetModel,
    system,
    prompt: userPrompt(request, opts.previous),
    tools,
    toolChoice: 'required',
    providerOptions: thinking(level),
    stopWhen: [hasToolCall('submit_widget'), hasToolCall('cannot_build'), stepCountIs(10)],
    abortSignal: opts.signal,
    // Until a try passes there is nothing to submit. After one, only a fix or the reply is left, which needs little
    // thinking; after a second good try the reply is forced (it no longer repeats the SQL, so forcing is safe).
    prepareStep: () =>
      !last.good
        ? { activeTools: ['try_widget', 'cannot_build'] }
        : last.goodTries >= 2
          ? { activeTools: ['submit_widget'], toolChoice: { type: 'tool', toolName: 'submit_widget' }, providerOptions: thinking('low') }
          : { activeTools: ['try_widget', 'submit_widget'], providerOptions: thinking('low') },
  })
  finish('done')

  const calls = result.steps.flatMap((s) => s.toolCalls)
  if (last.good) {
    const input = (calls.findLast((c) => c.toolName === 'submit_widget')?.input ?? {}) as { reply?: string; suggestions?: string[] }
    const { widget, html } = last.good
    return { ok: true, widget, html, reply: input.reply?.trim() || widget.explanation || widget.title, suggestions: short(input.suggestions) }
  }
  const cannot = calls.findLast((c) => c.toolName === 'cannot_build')
  if (cannot) {
    const c = cannot.input as { reason: string; alternatives?: string[] }
    return { ok: false, reason: c.reason, alternatives: short(c.alternatives) }
  }
  return {
    ok: false,
    reason: 'Widget se nepodařilo sestavit v daném počtu kroků. Zkuste zadání zjednodušit.',
    alternatives: [],
  }
}
