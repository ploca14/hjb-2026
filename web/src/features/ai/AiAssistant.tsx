import { useRef, useState } from 'react'
import { stepCountIs, streamText, type ModelMessage } from 'ai'
import { ClipboardCheck, Search, Sparkles, X } from 'lucide-react'
import { Drawer, DrawerBackdrop, DrawerClose, DrawerContent, DrawerTitle, DrawerTrigger } from '@ui-sdk/react/drawer'
import { useHasPermission } from '../../app/auth'
import { P } from '../../app/permissions'
import { Conversation, ConversationEmptyState } from './elements/conversation'
import { Message, MessageContent } from './elements/message'
import { PromptInput, PromptInputFooter, PromptInputSubmit, PromptInputTextarea } from './elements/prompt-input'
import { Suggestion, Suggestions } from './elements/suggestion'
import { Trace, TraceCollapsible, TraceGroup, TraceLine, type TraceStatus } from './elements/trace'
import { useVoiceInput, VoiceInputButton } from './elements/voice-input'
import { assistantModel } from './model'
import { ProposalCard, type Decision } from './ProposalCard'
import { FILTER_LABEL, SeriesResults, type SeriesResult } from './SeriesResults'
import { assistantTools, type FindSeriesInput, type FindSeriesOutput, type Proposal, type ProposeOutput } from './tools'

type Step = {
  id: string
  tool: string
  status: TraceStatus
  input?: FindSeriesInput
  total?: number
  names?: string[]
  refusal?: string
  candidates?: string[]
}
type Turn = {
  id: string
  role: 'user' | 'assistant'
  text: string
  steps: Step[]
  results: SeriesResult[]
  proposals: { id: string; proposal: Proposal }[]
  startedAt: number
  ms?: number
  error?: string
}

const SYSTEM = `Jsi asistent v aplikaci RT-CareFlow, která v Masarykově onkologickém ústavu sleduje konturování a plánování radioterapie (série → kroky: stažení dat, konturace, plánování, ověření, zadání do R&V, zahájení).
- Odpovídej česky jako kolega z oddělení: nejvýš 2–3 krátké věty, prostý text bez Markdownu.
- Výsledky nástroje findSeries se uživateli pod tvou odpovědí zobrazí automaticky jako přehledný seznam. Série proto NEVYPISUJ. Shrň jen počty a řekni, čím začít (nejvýš 1–2 pacienti jménem a proč).
- Data o sériích získávej jen nástrojem findSeries. Nic si nevymýšlej; když nástroj nic nevrátí, řekni to.
- O termínech rozhoduj podle polí daysToStart a highlights z nástroje, ne podle vlastního odhadu data.
- Změny (dokončení kroku, přiřazení řešitele) nikdy neprovádíš sám. Připrav je nástrojem proposeStepChange; uživatel návrh potvrdí nebo zamítne tlačítkem pod tvou odpovědí. Po připraveném návrhu napiš jen jednu krátkou větu, že návrh čeká na potvrzení. Netvrď, že je něco uloženo, dokud to uživatel nepotvrdí.
- Když jménu pacienta odpovídá víc sérií nebo pacientů, nebo proposeStepChange vrátí ok=false s candidates, nehádej: krátce se zeptej, koho uživatel myslí, a nabídni možnosti.
- Řádek v hranatých závorkách na začátku zprávy uživatele je stav jeho rozhodnutí o předchozích návrzích.`

const SUGGESTIONS = ['Co dnes hoří?', 'Které série čekají na plánování?', 'Kde chybí zakreslení?']

function seriesCount(n: number) {
  return n === 1 ? '1 série' : n >= 2 && n <= 4 ? `${n} série` : `${n} sérií`
}

function stepTitle(s: Step) {
  if (s.tool === 'proposeStepChange') {
    if (s.status === 'error') return 'Návrh se nepodařilo připravit'
    if (s.status === 'running') return 'Připravuji návrh'
    return s.refusal ? 'Návrh nelze připravit' : 'Návrh připraven'
  }
  if (s.status === 'error') return 'Data se nepodařilo načíst'
  return `${s.status === 'running' ? 'Hledám' : 'Prohledáno'}: ${queryLabel(s.input)}`
}

function stepCount(n: number) {
  return n >= 2 && n <= 4 ? `${n} kroky` : `${n} kroků`
}

function seconds(ms: number) {
  return `${(ms / 1000).toLocaleString('cs-CZ', { maximumFractionDigits: 1 })} s`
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
  // Decisions on proposals since the last message; the model learns them with the next question.
  const decisions = useRef<string[]>([])
  const voice = useVoiceInput(input, setInput)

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
      { id: crypto.randomUUID(), role: 'user', text, steps: [], results: [], proposals: [], startedAt: Date.now() },
      { id: answerId, role: 'assistant', text: '', steps: [], results: [], proposals: [], startedAt: Date.now() },
    ])
    const note = decisions.current.length ? `[${decisions.current.join(' ')}]\n` : ''
    decisions.current = []
    const userMessage: ModelMessage = { role: 'user', content: note + text }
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
              { id: part.toolCallId, tool: part.toolName, status: 'running', input: part.input as FindSeriesInput },
            ],
          }))
        else if (part.type === 'tool-result' && part.toolName === 'proposeStepChange') {
          const output = part.output as ProposeOutput
          patchStep(answerId, part.toolCallId, (s) => ({
            ...s,
            status: 'done',
            refusal: output.ok ? undefined : output.reason,
            candidates: output.ok ? undefined : output.candidates,
          }))
          if (output.ok)
            patch(answerId, (t) => ({
              ...t,
              proposals: [...t.proposals, { id: part.toolCallId, proposal: output.proposal }],
            }))
        } else if (part.type === 'tool-result') {
          const output = part.output as FindSeriesOutput
          patchStep(answerId, part.toolCallId, (s) => ({
            ...s,
            status: 'done',
            total: output.total,
            names: output.items.map((i) => `${i.patient} ${i.series}`),
          }))
          patch(answerId, (t) => ({ ...t, results: addResult(t.results, { input: part.input as FindSeriesInput, output }) }))
        } else if (part.type === 'tool-error')
          patchStep(answerId, part.toolCallId, (s) => ({ ...s, status: 'error' }))
        else if (part.type === 'error') throw part.error
      }
      history.current = [...history.current, userMessage, ...(await result.response).messages]
      patch(answerId, (t) => ({ ...t, ms: Date.now() - t.startedAt }))
    } catch (e) {
      console.error('AI assistant error', e)
      patch(answerId, (t) => ({ ...t, error: 'Asistent teď neodpovídá. Zkuste to znovu.' }))
    } finally {
      setBusy(false)
    }
  }

  const decided = (d: Decision, summary: string) =>
    decisions.current.push(
      d === 'accepted'
        ? `Uživatel potvrdil návrh „${summary}“, změna je uložená.`
        : `Uživatel zamítl návrh „${summary}“, nic se nezměnilo.`,
    )

  function renderStep(s: Step) {
    if (s.tool === 'proposeStepChange') return renderProposeStep(s)
    return (
      <TraceCollapsible
        key={s.id}
        icon={Search}
        status={s.status}
        title={stepTitle(s)}
        description={s.total !== undefined ? seriesCount(s.total) : undefined}
      >
        {s.names?.length ? (
          <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
            {s.names.slice(0, 6).map((n) => (
              <li key={n} className="truncate">
                {n}
              </li>
            ))}
            {s.names.length > 6 && <li>… a dalších {s.names.length - 6}</li>}
          </ul>
        ) : (
          'Nic nenalezeno.'
        )}
      </TraceCollapsible>
    )
  }

  function renderProposeStep(s: Step) {
    if (!s.refusal) return <TraceLine key={s.id} icon={ClipboardCheck} status={s.status} title={stepTitle(s)} />
    return (
      <TraceCollapsible key={s.id} icon={ClipboardCheck} status={s.status} title={stepTitle(s)}>
        {s.refusal}
        {s.candidates?.length ? ` Možnosti: ${s.candidates.join(', ')}.` : ''}
      </TraceCollapsible>
    )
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
        <header className="flex shrink-0 items-start gap-3 border-b border-line px-5 py-3.5">
          <div className="flex min-w-0 flex-1 flex-col">
            <DrawerTitle className="m-0 text-body leading-5 font-semibold">Asistent</DrawerTitle>
            <p className="m-0 text-small leading-5 text-muted">Hledá v sériích a navrhuje změny, které potvrdíte.</p>
          </div>
          <DrawerClose
            aria-label="Zavřít asistenta"
            className="-mr-1.5 inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-lg border-0 bg-transparent text-muted outline-none transition-colors duration-150 hover:bg-subtle hover:text-ink focus-visible:outline-2 focus-visible:outline-ink motion-reduce:transition-none"
          >
            <X size={16} aria-hidden />
          </DrawerClose>
        </header>

        <Conversation label="Konverzace s asistentem">
          {turns.length === 0 && (
            <ConversationEmptyState
              icon={Sparkles}
              title="Na co se chcete zeptat?"
              description="Zeptejte se, co hoří, nebo řekněte, co je hotové, a asistent připraví změnu k potvrzení."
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
                  {t.steps.length === 1 && <Trace>{renderStep(t.steps[0])}</Trace>}
                  {t.steps.length > 1 && (
                    <Trace>
                      <TraceGroup
                        running={t.ms === undefined}
                        summary={
                          t.ms === undefined
                            ? stepTitle(t.steps[t.steps.length - 1])
                            : `${stepCount(t.steps.length)} · ${seconds(t.ms)}`
                        }
                      >
                        {t.steps.map(renderStep)}
                      </TraceGroup>
                    </Trace>
                  )}
                  {t.text && <MessageContent from="assistant">{t.text}</MessageContent>}
                  {!t.text && !t.error && t.ms === undefined && t.steps.every((s) => s.status !== 'running') && (
                    <Trace>
                      <TraceLine icon={Sparkles} status="running" title="Přemýšlím…" />
                    </Trace>
                  )}
                  {t.proposals.map((p) => (
                    <ProposalCard key={p.id} proposal={p.proposal} onDecided={decided} />
                  ))}
                  {t.proposals.length === 0 &&
                    t.results.map((r) => (
                      <SeriesResults key={`${r.input.filter ?? ''}|${r.input.search ?? ''}`} {...r} />
                    ))}
                  {t.error && <p className="m-0 text-small text-warn">{t.error}</p>}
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
            placeholder={voice.listening ? 'Poslouchám…' : 'Napište, co potřebujete…'}
            label="Zpráva asistentovi"
          />
          <PromptInputFooter>
            <VoiceInputButton voice={voice} hint="Shift+Enter nový řádek" />
            <PromptInputSubmit disabled={busy || !input.trim()} />
          </PromptInputFooter>
        </PromptInput>
      </DrawerContent>
    </Drawer>
  )
}
