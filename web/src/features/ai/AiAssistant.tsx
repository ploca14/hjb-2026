import { useEffect, useRef, useState } from 'react'
import { stepCountIs, streamText, type ModelMessage } from 'ai'
import { ArrowUp, CircleCheck, CircleX, Search, Sparkles, X } from 'lucide-react'
import { useHasPermission } from '../../app/auth'
import { P } from '../../app/permissions'
import { cn } from '../../lib/cn'
import { assistantModel } from './model'
import { SeriesResults, type SeriesResult } from './SeriesResults'
import { assistantTools, type FindSeriesInput, type FindSeriesOutput } from './tools'

type TraceLine = { id: string; title: string; status: 'running' | 'done' | 'error' }
type Turn = { id: string; role: 'user' | 'assistant'; text: string; trace: TraceLine[]; results: SeriesResult[]; error?: string }

const SYSTEM = `Jsi asistent v aplikaci RT-CareFlow, která v Masarykově onkologickém ústavu sleduje konturování a plánování radioterapie (série → kroky: stažení dat, konturace, plánování, ověření, zadání do R&V, zahájení).
- Odpovídej česky jako kolega z oddělení: nejvýš 2–3 krátké věty, prostý text bez Markdownu.
- Výsledky nástroje findSeries se uživateli pod tvou odpovědí zobrazí automaticky jako přehledný seznam. Série proto NEVYPISUJ. Shrň jen počty a řekni, čím začít (nejvýš 1–2 pacienti jménem a proč).
- Data o sériích získávej jen nástrojem findSeries. Nic si nevymýšlej; když nástroj nic nevrátí, řekni to.
- O termínech rozhoduj podle polí daysToStart a highlights z nástroje, ne podle vlastního odhadu data.
- Zatím jen čteš a radíš, nic neměníš.`

const RUNNING: Record<string, string> = { findSeries: 'Hledání sérií' }

function summarize(toolName: string, output: unknown): string {
  if (toolName === 'findSeries' && output && typeof output === 'object' && 'total' in output) {
    const n = Number((output as { total: number }).total)
    return n === 1 ? 'Nalezena 1 série' : n >= 2 && n <= 4 ? `Nalezeny ${n} série` : `Nalezeno ${n} sérií`
  }
  return 'Hotovo'
}

/** The same query asked twice shows once (the latest answer wins). */
function addResult(results: SeriesResult[], next: SeriesResult): SeriesResult[] {
  const key = (r: SeriesResult) => `${r.input.filter ?? ''}|${r.input.search ?? ''}`
  return [...results.filter((r) => key(r) !== key(next)), next]
}

/** Demo-only assistant panel (AGENTS.md § "AI features"). Read-only for now: it answers, it doesn't change data. */
export default function AiAssistant() {
  const has = useHasPermission()
  const [open, setOpen] = useState(false)
  const [turns, setTurns] = useState<Turn[]>([])
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const history = useRef<ModelMessage[]>([])
  const feedRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    feedRef.current?.scrollTo({ top: feedRef.current.scrollHeight })
  }, [turns])

  if (!has(P.seriesRead)) return null

  const patch = (id: string, fn: (t: Turn) => Turn) => setTurns((ts) => ts.map((t) => (t.id === id ? fn(t) : t)))

  async function send() {
    const text = input.trim()
    if (!text || busy) return
    setInput('')
    setBusy(true)
    const answerId = crypto.randomUUID()
    setTurns((ts) => [
      ...ts,
      { id: crypto.randomUUID(), role: 'user', text, trace: [], results: [] },
      { id: answerId, role: 'assistant', text: '', trace: [], results: [] },
    ])
    const userMessage: ModelMessage = { role: 'user', content: text }
    try {
      const result = streamText({
        model: assistantModel,
        system: SYSTEM,
        messages: [...history.current, userMessage],
        tools: assistantTools,
        stopWhen: stepCountIs(5),
      })
      for await (const part of result.fullStream) {
        if (part.type === 'text-delta') patch(answerId, (t) => ({ ...t, text: t.text + part.text }))
        else if (part.type === 'tool-call')
          patch(answerId, (t) => ({
            ...t,
            trace: [...t.trace, { id: part.toolCallId, title: RUNNING[part.toolName] ?? part.toolName, status: 'running' }],
          }))
        else if (part.type === 'tool-result')
          patch(answerId, (t) => ({
            ...t,
            trace: t.trace.map((l) =>
              l.id === part.toolCallId ? { ...l, status: 'done', title: summarize(part.toolName, part.output) } : l,
            ),
            results:
              part.toolName === 'findSeries'
                ? addResult(t.results, { input: part.input as FindSeriesInput, output: part.output as FindSeriesOutput })
                : t.results,
          }))
        else if (part.type === 'tool-error')
          patch(answerId, (t) => ({
            ...t,
            trace: t.trace.map((l) => (l.id === part.toolCallId ? { ...l, status: 'error', title: 'Data se nepodařilo načíst' } : l)),
          }))
        else if (part.type === 'error') throw part.error
      }
      history.current = [...history.current, userMessage, ...(await result.response).messages]
    } catch (e) {
      console.error('AI assistant error', e)
      patch(answerId, (t) => ({ ...t, error: 'Asistent teď neodpovídá. Zkuste to znovu.' }))
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      {!open && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="fixed right-5 bottom-5 z-30 inline-flex h-12 cursor-pointer items-center gap-2 rounded-full border-0 bg-action px-5 text-body text-on-strong shadow-pop outline-none hover:bg-action-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
        >
          <Sparkles size={18} aria-hidden /> Asistent
        </button>
      )}
      {open && (
        <aside
          aria-label="Asistent"
          className="fixed top-0 right-0 z-30 flex h-full w-[min(400px,100vw)] flex-col border-l border-line bg-surface shadow-pop"
        >
          <header className="flex h-14 shrink-0 items-center gap-2 border-b border-line px-4">
            <Sparkles size={18} aria-hidden />
            <span className="font-semibold">Asistent</span>
            <button
              type="button"
              aria-label="Zavřít asistenta"
              onClick={() => setOpen(false)}
              className="ml-auto inline-flex size-9 cursor-pointer items-center justify-center rounded-md border-0 bg-transparent text-ink hover:bg-subtle"
            >
              <X size={18} aria-hidden />
            </button>
          </header>

          <div ref={feedRef} className="flex flex-1 flex-col gap-4 overflow-y-auto p-4" aria-live="polite">
            {turns.length === 0 && (
              <p className="text-muted">Zeptejte se třeba „Co dnes hoří?“ nebo „Jak je na tom Balogová?“</p>
            )}
            {turns.map((t) =>
              t.role === 'user' ? (
                <div key={t.id} className="max-w-[85%] self-end rounded-2xl bg-subtle px-3 py-2 whitespace-pre-wrap">
                  {t.text}
                </div>
              ) : (
                <div key={t.id} className="flex flex-col gap-2">
                  {t.trace.length > 0 && (
                    <ul className="m-0 flex list-none flex-col gap-1 p-0 text-small text-muted">
                      {t.trace.map((l) => (
                        <li key={l.id} className="flex items-center gap-2">
                          {l.status === 'error' ? (
                            <CircleX size={16} className="text-warn" aria-hidden />
                          ) : l.status === 'done' ? (
                            <CircleCheck size={16} className="text-ok" aria-hidden />
                          ) : (
                            <Search size={16} aria-hidden />
                          )}
                          <span className={cn(l.status === 'running' && 'animate-pulse')}>{l.title}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                  {t.text && <div className="whitespace-pre-wrap">{t.text}</div>}
                  {t.results.map((r, i) => (
                    <SeriesResults key={i} {...r} />
                  ))}
                  {!t.text && !t.error && busy && t.trace.every((l) => l.status !== 'running') && (
                    <div className="animate-pulse text-muted">Přemýšlím…</div>
                  )}
                  {t.error && <div className="text-warn">{t.error}</div>}
                </div>
              ),
            )}
          </div>

          <form
            className="shrink-0 border-t border-line p-3"
            onSubmit={(e) => {
              e.preventDefault()
              void send()
            }}
          >
            <div className="flex items-end gap-2 rounded-xl border border-line-strong bg-surface p-2 focus-within:outline-2 focus-within:outline-ink">
              <textarea
                id="ai-input"
                rows={1}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault()
                    void send()
                  }
                }}
                placeholder="Napište, co potřebujete…"
                aria-label="Zpráva asistentovi"
                className="max-h-32 min-h-9 flex-1 resize-none border-0 bg-transparent px-2 py-1.5 outline-none"
              />
              <button
                type="submit"
                aria-label="Odeslat"
                disabled={busy || !input.trim()}
                className="inline-flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-full border-0 bg-action text-on-strong disabled:cursor-not-allowed disabled:opacity-40"
              >
                <ArrowUp size={18} aria-hidden />
              </button>
            </div>
          </form>
        </aside>
      )}
    </>
  )
}
