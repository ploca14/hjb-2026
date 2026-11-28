import { useRef, useState } from 'react'
import { stepCountIs, streamText, type ModelMessage } from 'ai'
import { Search, Sparkles, X } from 'lucide-react'
import { Drawer, DrawerBackdrop, DrawerClose, DrawerContent, DrawerTitle, DrawerTrigger } from '@ui-sdk/react/drawer'
import { useHasPermission } from '../../app/auth'
import { P } from '../../app/permissions'
import { Conversation, ConversationEmptyState } from './elements/conversation'
import { Message, MessageContent } from './elements/message'
import { PromptInput, PromptInputSubmit, PromptInputTextarea } from './elements/prompt-input'
import { Suggestion, Suggestions } from './elements/suggestion'
import { Trace, TraceCollapsible, TraceLine, type TraceStatus } from './elements/trace'
import { assistantModel } from './model'
import { FILTER_LABEL, SeriesResults, type SeriesResult } from './SeriesResults'
import { assistantTools, type FindSeriesInput, type FindSeriesOutput } from './tools'

type Step = { id: string; status: TraceStatus; title: string; input?: FindSeriesInput; total?: number }
type Turn = { id: string; role: 'user' | 'assistant'; text: string; steps: Step[]; results: SeriesResult[]; error?: string }

const SYSTEM = `Jsi asistent v aplikaci RT-CareFlow, která v Masarykově onkologickém ústavu sleduje konturování a plánování radioterapie (série → kroky: stažení dat, konturace, plánování, ověření, zadání do R&V, zahájení).
- Odpovídej česky jako kolega z oddělení: nejvýš 2–3 krátké věty, prostý text bez Markdownu.
- Výsledky nástroje findSeries se uživateli pod tvou odpovědí zobrazí automaticky jako přehledný seznam. Série proto NEVYPISUJ. Shrň jen počty a řekni, čím začít (nejvýš 1–2 pacienti jménem a proč).
- Data o sériích získávej jen nástrojem findSeries. Nic si nevymýšlej; když nástroj nic nevrátí, řekni to.
- O termínech rozhoduj podle polí daysToStart a highlights z nástroje, ne podle vlastního odhadu data.
- Zatím jen čteš a radíš, nic neměníš.`

const SUGGESTIONS = ['Co dnes hoří?', 'Které série čekají na plánování?', 'Kde chybí zakreslení?']

function found(n: number) {
  return n === 1 ? 'Nalezena 1 série' : n >= 2 && n <= 4 ? `Nalezeny ${n} série` : `Nalezeno ${n} sérií`
}

function queryLabel(input?: FindSeriesInput) {
  if (!input) return ''
  return input.search ? `příjmení „${input.search}“` : (FILTER_LABEL[input.filter ?? 'All'] ?? input.filter ?? '')
}

// The same query asked twice shows once; the latest answer wins.
function addResult(results: SeriesResult[], next: SeriesResult): SeriesResult[] {
  const key = (r: SeriesResult) => `${r.input.filter ?? ''}|${r.input.search ?? ''}`
  return [...results.filter((r) => key(r) !== key(next)), next]
}

const floatingButton =
  'fixed right-5 bottom-5 z-30 inline-flex h-12 cursor-pointer items-center gap-2 rounded-full border-0 bg-action px-5 text-body text-on-strong shadow-pop outline-none transition-[scale,background-color] duration-150 ease-(--ease-out) hover:bg-action-hover active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink motion-reduce:transition-none'

/** Demo-only assistant (AGENTS.md § "AI features"). Read-only: it answers, it doesn't change data. */
export default function AiAssistant() {
  const has = useHasPermission()
  const [open, setOpen] = useState(false)
  const [turns, setTurns] = useState<Turn[]>([])
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const history = useRef<ModelMessage[]>([])

  if (!has(P.seriesRead)) return null

  const patch = (id: string, fn: (t: Turn) => Turn) => setTurns((ts) => ts.map((t) => (t.id === id ? fn(t) : t)))
  const patchStep = (turnId: string, stepId: string, fn: (s: Step) => Step) =>
    patch(turnId, (t) => ({ ...t, steps: t.steps.map((s) => (s.id === stepId ? fn(s) : s)) }))

  async function ask(question: string) {
    const text = question.trim()
    if (!text || busy) return
    setInput('')
    setBusy(true)
    const answerId = crypto.randomUUID()
    setTurns((ts) => [
      ...ts,
      { id: crypto.randomUUID(), role: 'user', text, steps: [], results: [] },
      { id: answerId, role: 'assistant', text: '', steps: [], results: [] },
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
            steps: [
              ...t.steps,
              { id: part.toolCallId, status: 'running', title: 'Hledání sérií', input: part.input as FindSeriesInput },
            ],
          }))
        else if (part.type === 'tool-result') {
          const output = part.output as FindSeriesOutput
          patchStep(answerId, part.toolCallId, (s) => ({ ...s, status: 'done', title: found(output.total), total: output.total }))
          patch(answerId, (t) => ({ ...t, results: addResult(t.results, { input: part.input as FindSeriesInput, output }) }))
        } else if (part.type === 'tool-error')
          patchStep(answerId, part.toolCallId, (s) => ({ ...s, status: 'error', title: 'Data se nepodařilo načíst' }))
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
    <Drawer side="right" open={open} onOpenChange={setOpen}>
      <DrawerTrigger className={floatingButton}>
        <Sparkles size={18} aria-hidden /> Asistent
      </DrawerTrigger>
      <DrawerBackdrop className="fixed inset-0 m-0 size-full max-h-none max-w-none border-0 bg-ink/20 p-0" />
      <DrawerContent
        keepMounted
        initialFocus="#ai-input"
        className="flex h-full w-[min(420px,100vw)] flex-col border-l border-line bg-surface shadow-pop outline-none"
      >
        <header className="flex h-14 shrink-0 items-center gap-2 border-b border-line px-4">
          <Sparkles size={18} aria-hidden />
          <DrawerTitle className="m-0 text-body font-semibold">Asistent</DrawerTitle>
          <DrawerClose
            aria-label="Zavřít asistenta"
            className="ml-auto inline-flex size-9 cursor-pointer items-center justify-center rounded-md border-0 bg-transparent text-ink outline-none hover:bg-subtle focus-visible:outline-2 focus-visible:outline-ink"
          >
            <X size={18} aria-hidden />
          </DrawerClose>
        </header>

        <Conversation label="Konverzace s asistentem">
          {turns.length === 0 && (
            <ConversationEmptyState
              title="Na co se chcete zeptat?"
              description="Asistent hledá v aktuálních sériích. Zatím jen radí, nic nemění."
            >
              <Suggestions>
                {SUGGESTIONS.map((s) => (
                  <Suggestion key={s} suggestion={s} onPick={(q) => void ask(q)} />
                ))}
              </Suggestions>
            </ConversationEmptyState>
          )}
          {turns.map((t) => (
            <Message key={t.id} from={t.role}>
              {t.role === 'user' ? (
                <MessageContent from="user">{t.text}</MessageContent>
              ) : (
                <>
                  {t.steps.length > 0 && (
                    <Trace>
                      {t.steps.map((s) => (
                        <TraceCollapsible key={s.id} line={<TraceLine icon={Search} status={s.status} title={s.title} />}>
                          Hledáno: {queryLabel(s.input)}
                          {s.total !== undefined && ` · výsledek ${s.total}`}
                        </TraceCollapsible>
                      ))}
                    </Trace>
                  )}
                  {t.text && <MessageContent from="assistant">{t.text}</MessageContent>}
                  {!t.text && !t.error && busy && t.steps.every((s) => s.status !== 'running') && (
                    <TraceLine icon={Sparkles} status="running" title="Přemýšlím…" />
                  )}
                  {t.results.map((r) => (
                    <SeriesResults key={`${r.input.filter ?? ''}|${r.input.search ?? ''}`} {...r} />
                  ))}
                  {t.error && <p className="m-0 text-warn">{t.error}</p>}
                </>
              )}
            </Message>
          ))}
        </Conversation>

        <PromptInput onSubmit={() => void ask(input)}>
          <PromptInputTextarea
            id="ai-input"
            value={input}
            onValueChange={setInput}
            onSubmit={() => void ask(input)}
            placeholder="Napište, co potřebujete…"
            label="Zpráva asistentovi"
          />
          <PromptInputSubmit disabled={busy || !input.trim()} />
        </PromptInput>
      </DrawerContent>
    </Drawer>
  )
}
