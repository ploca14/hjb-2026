import { generateText, hasToolCall, stepCountIs, tool } from 'ai'
import { z } from 'zod'
import { assistantModel } from '../model'
import { widgetApi, type SaveWidget } from './api'
import { systemInstruction } from './prompt'

/** One line of the trace. Repeated attempts of the same action stay one line with a count. */
export type Progress = {
  label: string
  status: 'running' | 'done' | 'error'
  detail?: string
  count: number
}

export type GenerateResult = { ok: true; widget: Omit<SaveWidget, 'prompt'>; html: string } | { ok: false; reason: string }

let schemaCache: Promise<string> | null = null
const schema = () => (schemaCache ??= widgetApi.schema().catch((e) => ((schemaCache = null), Promise.reject(e))))

/**
 * Runs the widget builder in the browser, like the assistant: Gemini through our gateway, tools that try SQL and
 * templates on the backend, and two closing tools (submit_widget / cannot_build) without execute, which end the loop.
 * The backend checks the submitted SQL and template again when the widget is saved.
 */
export async function generateWidget(
  request: string,
  opts: { signal?: AbortSignal; onProgress?: (p: Progress[]) => void },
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
      }),
    }),
    cannot_build: tool({
      description: 'Ukončí práci, když požadavek nejde z dostupných dat splnit.',
      inputSchema: z.object({
        reason: z.string().describe('Česky, proč to nejde a co by šlo místo toho'),
      }),
    }),
  }

  push('Čtu popis dat')
  const system = systemInstruction(await schema())
  finish('done')

  const result = await generateText({
    model: assistantModel,
    system,
    prompt: request,
    tools,
    toolChoice: 'required',
    stopWhen: [hasToolCall('submit_widget'), hasToolCall('cannot_build'), stepCountIs(14)],
    abortSignal: opts.signal,
    // Gemini likes to keep polishing the SQL. A checked template ends the work; three good queries end the SQL part.
    prepareStep: () =>
      last.preview
        ? { activeTools: ['submit_widget'], toolChoice: { type: 'tool', toolName: 'submit_widget' } }
        : last.goodQueries >= 3
          ? { activeTools: ['check_template', 'submit_widget', 'cannot_build'] }
          : {},
  })

  const calls = result.steps.flatMap((s) => s.toolCalls)
  const cannot = calls.findLast((c) => c.toolName === 'cannot_build')
  const submit = calls.findLast((c) => c.toolName === 'submit_widget')

  if (submit) {
    const w = submit.input as {
      title: string
      explanation: string
      sql: string
      template: string
    }
    // Render exactly what was submitted (it may differ from the last check).
    const html =
      last.preview && last.preview.sql === w.sql && last.preview.template === w.template
        ? last.preview.html
        : await widgetApi.preview(w.sql, w.template, opts.signal).then((r) => {
            if (!r.ok || r.html == null) throw new Error(r.error ?? 'Widget nejde vykreslit.')
            return r.html
          })
    return { ok: true, widget: w, html }
  }
  if (cannot) return { ok: false, reason: (cannot.input as { reason: string }).reason }
  return {
    ok: false,
    reason: 'Widget se nepodařilo sestavit v daném počtu kroků. Zkuste zadání zjednodušit.',
  }
}
