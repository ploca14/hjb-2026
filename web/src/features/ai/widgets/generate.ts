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

/** What Gemini built: the widget to save, its HTML, and for the chat a short reply and follow-up changes to offer. */
export type BuiltWidget = Omit<SaveWidget, 'prompt'>
export type GenerateResult =
  | { ok: true; widget: BuiltWidget; html: string; reply: string; suggestions: string[] }
  | { ok: false; reason: string; alternatives: string[] }

/** A change to a widget already built in this conversation. */
export type Previous = { requests: string[]; widget: BuiltWidget }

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
    'Uprav widget podle změny a zbytek nech, jak je. Změněný dotaz i šablonu znovu ověř nástroji.',
  ].join('\n')
}

let schemaCache: Promise<string> | null = null
const schema = () => (schemaCache ??= widgetApi.schema().catch((e) => ((schemaCache = null), Promise.reject(e))))

/**
 * Runs the widget builder in the browser, like the assistant: Gemini through our gateway, tools that try SQL and
 * templates on the backend, and two closing tools (submit_widget / cannot_build) without execute, which end the loop.
 * The backend checks the submitted SQL and template again when the widget is saved.
 */
export async function generateWidget(
  request: string,
  opts: { signal?: AbortSignal; onProgress?: (p: Progress[]) => void; previous?: Previous; model?: LanguageModel },
): Promise<GenerateResult> {
  const steps: Progress[] = []
  const push = (label: string) => {
    const prev = steps.at(-1)
    if (prev?.label === label) Object.assign(prev, { status: 'running', count: prev.count + 1 })
    else steps.push({ label, status: 'running', count: 1 })
    opts.onProgress?.(steps.map((x) => ({ ...x })))
  }
  const finish = (status: Progress['status'], detail?: string) => {
    const last = steps.at(-1)
    if (last) Object.assign(last, { status, detail })
    opts.onProgress?.(steps.map((x) => ({ ...x })))
  }

  // An object, not lets: TypeScript can't see the tools assign it and would narrow a let to its initial value.
  const last: {
    preview: { sql: string; template: string; html: string } | null
    goodQueries: number
  } = { preview: null, goodQueries: 0 }

  const tools = {
    dry_run_sql: tool({
      description: 'Spustí SELECT nad pohledy widgets.* a vrátí sloupce, počet řádků a až 5 ukázkových řádků, nebo chybu.',
      inputSchema: z.object({
        sql: z.string().describe('Jeden T-SQL SELECT nad pohledy widgets.*'),
      }),
      execute: async ({ sql }) => {
        push('Zkouším dotaz nad daty')
        const r = await widgetApi.dryRun(sql, opts.signal)
        if (r.ok) last.goodQueries++
        finish(r.ok ? 'done' : 'error', r.ok ? `${r.rowCount} řádků` : (r.error ?? undefined))
        return r
      },
    }),
    check_template: tool({
      description:
        'Vykreslí Scriban šablonu s řádky z dotazu (a jednou bez řádků) a vrátí chybu nebo výsledné HTML. ' + 'Zavolej před submit_widget.',
      inputSchema: z.object({ sql: z.string(), template: z.string() }),
      execute: async ({ sql, template }) => {
        push('Sestavuji zobrazení')
        const r = await widgetApi.preview(sql, template, opts.signal)
        finish(r.ok ? 'done' : 'error', r.ok ? undefined : (r.error ?? undefined))
        if (r.ok && r.html != null) last.preview = { sql, template, html: r.html }
        // The model needs to know it worked, not the whole HTML back.
        return r.ok ? { ok: true, rowCount: r.rowCount, htmlLength: r.html?.length ?? 0 } : { ok: false, error: r.error }
      },
    }),
    submit_widget: tool({
      description: 'Odevzdá hotový widget. SQL a šablona musí projít dry_run_sql a check_template.',
      inputSchema: z.object({
        title: z.string().describe('Krátký český název, max. 60 znaků'),
        explanation: z.string().describe('Jedna česká věta: co se počítá (jednotka) a které záznamy'),
        sql: z.string(),
        template: z.string(),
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

  push('Čtu popis dat')
  const system = systemInstruction(await schema())
  finish('done')

  const result = await generateText({
    model: opts.model ?? widgetModel,
    system,
    prompt: userPrompt(request, opts.previous),
    tools,
    toolChoice: 'required',
    stopWhen: [hasToolCall('submit_widget'), hasToolCall('cannot_build'), stepCountIs(14)],
    abortSignal: opts.signal,
    // Gemini likes to keep polishing the SQL. Three good queries end the SQL part; a checked template leaves only
    // re-checking or submitting. Submitting isn't forced: forced, Flash models submit empty or placeholder fields.
    prepareStep: () =>
      last.preview
        ? { activeTools: ['check_template', 'submit_widget'] }
        : last.goodQueries >= 3
          ? { activeTools: ['check_template', 'submit_widget', 'cannot_build'] }
          : {},
  })

  const calls = result.steps.flatMap((s) => s.toolCalls)
  const cannot = calls.findLast((c) => c.toolName === 'cannot_build')
  const submit = calls.findLast((c) => c.toolName === 'submit_widget')

  // The widget is what was last checked: the SQL and template that passed check_template, not whatever the submit
  // call repeats (models sometimes resend them empty, as placeholders or changed and unchecked).
  const checked = last.preview as { sql: string; template: string; html: string } | null
  if (submit || checked) {
    const input = (submit?.input ?? {}) as Partial<BuiltWidget> & { reply?: string; suggestions?: string[] }
    const w: BuiltWidget = {
      title: (input.title?.trim() || request).slice(0, 60),
      explanation: input.explanation?.trim() ?? '',
      sql: checked?.sql ?? input.sql ?? '',
      template: checked?.template ?? input.template ?? '',
    }
    let html = checked?.html
    if (html == null) {
      const r = await widgetApi.preview(w.sql, w.template, opts.signal)
      if (!r.ok || r.html == null) throw new Error(r.error ?? 'Widget nejde vykreslit.')
      html = r.html
    }
    // Only the four fields above are saved; the reply and suggestions are for the chat.
    return { ok: true, widget: w, html, reply: input.reply?.trim() || w.explanation || w.title, suggestions: short(input.suggestions) }
  }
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
