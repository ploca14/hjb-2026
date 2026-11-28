import { useEffect, useRef, useState, type ReactNode } from 'react'
import { stepCountIs, streamText, type ModelMessage } from 'ai'
import type { AgentAction } from '@ui-sdk/react/agent'
import { ChevronDown, Eye, MousePointerClick, Search, Sparkles, Square, Undo2, X } from 'lucide-react'
import { useHasPermission } from '../../app/auth'
import { P } from '../../app/permissions'
import { Button, IconButton } from '../../components/ui/Button'
import { Button as UiButton } from '@ui-sdk/react/button'
import { cn } from '../../lib/cn'
import { connectStepHooks, itemLabel, needsPerson, takeObservedChanges, uiHistory, uiTools } from './agent'
import { AgentCursor, cursor, mention, targetOf } from './cursor'
import { Conversation } from './elements/conversation'
import { Message, MessageContent } from './elements/message'
import { PromptInputSubmit, PromptInputTextarea } from './elements/prompt-input'
import { Suggestion, Suggestions } from './elements/suggestion'
import { Trace, TraceGroup, TraceLine, type TraceStatus } from './elements/trace'
import { useVoiceInput, VoiceInputButton } from './elements/voice-input'
import { assistantModel, assistantProviderOptions } from './model'
import { assistantTools, FILTER_LABEL, type FindSeriesInput } from './tools'
import './elements/shimmer.css'

type Activity = { id: string; kind: 'ui' | 'look' | 'search'; text: string; status: TraceStatus }
type Turn = { id: string; role: 'user' | 'assistant'; text: string; steps: Activity[]; startedAt: number; ms?: number; error?: string }
type Pending = { title: string; detail: string; answer: (yes: boolean) => void }

const SYSTEM = `Jsi asistent v aplikaci RT-CareFlow (Masarykův onkologický ústav), která sleduje konturování a plánování radioterapie (série → kroky: stažení dat, konturace, plánování, ověření, zadání do R&V, zahájení).
Pracuješ v aplikaci stejně jako uživatel: ovládáš skutečné prvky stránky nástroji snapshot, query a act. Uživatel vidí každý tvůj krok, proto postupuj po stránkách jako člověk.
Odpovídej česky, krátce (1–2 věty), prostý text bez Markdownu.

Jak na to:
- Na začátku zprávy uživatele je v hranatých závorkách stránka, na které je, a co mezitím na stránce sám změnil. Když si nejsi jistý, co na stránce je, udělej snapshot.
- Nejdřív přejdi na správnou stránku, teprve pak používej její prvky (jinak je aplikace hledá po ostatních stránkách a záložkách). Na Přehled sérií vede „Přehled sérií“ v menu nebo „Zpět na seznam“ na detailu série. Prvky přehledu: dlaždice, „Filtr sérií“, „Hledat“, tabulka „Série“.
- Otázky typu „co hoří“: na Přehledu sérií zapni odpovídající dlaždici nebo hodnotu v „Filtr sérií“, ať je výsledek vidět, a výsledek shrň. Čísla rychle dá findSeries.
- Najít pacienta: na Přehledu sérií (když tam nejsi, stiskni „Přehled sérií“) napiš příjmení do pole „Hledat“, pak zjisti řádky přes query within „Série“ a otevři ten správný akcí openRow na „Série“. Když odpovídá víc pacientů nebo sérií, zeptej se, kterého uživatel myslí.
- Dokončit krok: na detailu série stiskni „Hotovo“ (tlačítko v řádku otevřeného kroku). Otevře se formulář: osobu vyber v poli „Předat – <další krok>“ (možnosti zjistíš přes query within to pole), pak stiskni „Potvrdit“. Potvrzení schvaluje uživatel; když odmítne, nic se neuložilo a řekni to.
- „fyzik D“ znamená radiologického fyzika, jehož jméno nebo příjmení začíná na D. Když odpovídá víc lidí, nehádej: zeptej se a vyjmenuj je. Formulář nech otevřený, po odpovědi pokračuj.
- Pole „Řešitel – <krok>“ ukládá hned, i to schvaluje uživatel.
- Rozpracovaný formulář ti nebrání přejít jinam: když uživatel chce něco jiného, klidně odejdi, formulář se zavře bez uložení.
- Počty ber z čísla na dlaždici nebo ve „Filtr sérií“, případně z total ve findSeries, nikdy z počtu řádků v tabulce (ta má stránky).
- Když v odpovědi mluvíš o něčem, co je na stránce vidět (krok, pole, řádek, dlaždice), označ to odkazem [text](ref:c52) s ref z posledního snapshotu nebo act. Uživatel pak na stránce uvidí, o čem mluvíš. Text odkazu musí popisovat přesně ten prvek, na který ref ukazuje: u pole „Řešitel – Plánování“ je to jméno řešitele („fyzik David D.“), ne název kroku; u tlačítka jeho text. Odkazuj jen na ref, které na stránce opravdu jsou; nejvýš 3 v odpovědi.
- Rodná čísla nevypisuj; pacienty rozlišuj jménem, sérií a stavem.
- Netvrď, že je něco uložené, dokud act nevrátí úspěch u „Potvrdit“. Nic nemaž, nearchivuj a neměň nic, o co uživatel nežádal.`

const SUGGESTIONS = ['Co dnes hoří?', 'Nagy má hotovou konturaci, plánovat bude fyzik D.', 'Které série čekají na plánování?']

const quote = (v: unknown) => `„${String(v)}“`
const looksLikeId = (v: unknown) => typeof v === 'string' && /^\d+$/.test(v)

function seconds(ms: number) {
  return `${(ms / 1000).toLocaleString('cs-CZ', { maximumFractionDigits: 1 })} s`
}

function stepCount(n: number) {
  return n === 1 ? '1 krok' : n >= 2 && n <= 4 ? `${n} kroky` : `${n} kroků`
}

type Items = { value?: unknown; label?: string }[]
/** Remember item labels from what the agent read (snapshot/query), so a step on value "44" reads "D-anonym David". */
function learnItems(output: unknown, into: Map<string, string>) {
  const list = Array.isArray(output) ? output : []
  for (const c of list as { ref?: string; items?: Items }[])
    for (const i of c.items ?? []) if (c.ref && i.label !== undefined) into.set(`${c.ref}|${String(i.value)}`, i.label)
}

/** One line per step, in the words a person would use. Item ids are shown by their label. */
function describe(s: AgentAction, el: HTMLElement | null, lastLabel: Map<string, string>) {
  const label = s.label ?? ''
  const v = s.args[0]
  switch (s.action) {
    case 'press':
      return `Klikám na ${quote(v ?? label)}`
    case 'setValue': {
      const named = itemLabel(s.ref, v) ?? lastLabel.get(`${s.ref}|${String(v)}`)
      if (v !== undefined && !named && !looksLikeId(v)) lastLabel.set(s.ref, String(v))
      const shown = named ?? (looksLikeId(v) ? (lastLabel.get(s.ref) ?? v) : v)
      return s.component === 'input' ? `Píšu ${quote(shown)} do pole ${quote(label)}` : `Vybírám ${quote(shown)} · ${label}`
    }
    case 'setPressed':
      return `Zapínám ${quote(label)}`
    case 'openRow': {
      const row = el?.closest('tr') ?? el
      const cells = Array.from(row?.querySelectorAll('td') ?? [])
        .filter((c) => !c.querySelector('button'))
        .map((c) => c.textContent?.trim() ?? '')
      // Surname and first name, never the birth number (first text column).
      const name = cells.filter((c) => c && !/^\d+$/.test(c) && !/^(Zobrazit|Skrýt)\b/.test(c)).slice(0, 2).join(' ')
      return name ? `Otevírám sérii ${quote(name)}` : 'Otevírám řádek'
    }
    case 'setOpen':
      return `Otevírám ${quote(label)}`
    default:
      return `${label} · ${s.action}`
  }
}

/** What the person is asked to approve: the form's own sentence ("Dokončit „Konturace“. Předat krok Plánování: …"). */
function confirmText(s: AgentAction, el: HTMLElement | null, lastLabel: Map<string, string>) {
  const form = el?.closest('form')
  if (form) {
    const lines = form.innerText
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l && !/^(Zrušit|Potvrdit)$/.test(l))
    return { title: lines[0] ?? 'Potvrdit změnu', detail: lines.slice(1).join(' ') }
  }
  if (s.action === 'setValue' && /^Řešitel/.test(s.label ?? '')) {
    const who = itemLabel(s.ref, s.args[0]) ?? (looksLikeId(s.args[0]) ? lastLabel.get(s.ref) : s.args[0])
    return { title: `Změnit řešitele: ${(s.label ?? '').replace(/^Řešitel – /, '')}`, detail: `Nový řešitel: ${who ?? s.args[0]}` }
  }
  return { title: `Asistent chce: ${describe(s, el, lastLabel).toLowerCase()}`, detail: '' }
}

const MENTION = /\[([^\]]+)\]\(ref:([A-Za-z0-9_-]+)\)/g

/** "[krok Plánování](ref:c52)" becomes a phrase that shows c52 on the page; an unfinished link while streaming is hidden. */
function withMentions(text: string) {
  const clean = text.replace(/\[[^\]]*\]?(\(r?e?f?:?[A-Za-z0-9_-]*)?$/, '')
  const parts: ReactNode[] = []
  let last = 0
  for (const m of clean.matchAll(MENTION)) {
    parts.push(clean.slice(last, m.index))
    const [, label, ref] = m
    parts.push(
      <UiButton
        key={`${m.index}-${ref}`}
        type="button"
        onMouseEnter={() => mention.show(ref)}
        onMouseLeave={() => mention.show(null)}
        onFocus={() => mention.show(ref)}
        onBlur={() => mention.show(null)}
        onClick={() => mention.reveal(ref)}
        className="cursor-pointer rounded-sm border-0 bg-transparent p-0 text-inherit underline decoration-info decoration-2 underline-offset-[3px] outline-none hover:bg-info/10 focus-visible:outline-2 focus-visible:outline-info"
      >
        {label}
      </UiButton>,
    )
    last = m.index + m[0].length
  }
  parts.push(clean.slice(last))
  return parts
}

/** Demo-only assistant (AGENTS.md § "AI features"): a floating bar; the agent works in the real UI, the person commits. */
export default function AiAssistant() {
  const has = useHasPermission()
  const [open, setOpen] = useState(false)
  const [turns, setTurns] = useState<Turn[]>([])
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const [logOpen, setLogOpen] = useState(true)
  const [pending, setPending] = useState<Pending | null>(null)
  const [agentChanged, setAgentChanged] = useState(false)
  const history = useRef<ModelMessage[]>([])
  const turn = useRef<{ id: string; abort: AbortController } | null>(null)
  const lastLabel = useRef(new Map<string, string>())
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const voice = useVoiceInput(input, setInput)

  const patch = (id: string, fn: (t: Turn) => Turn) => setTurns((ts) => ts.map((t) => (t.id === id ? fn(t) : t)))
  const addActivity = (a: Omit<Activity, 'id' | 'status'>) => {
    const id = turn.current?.id
    if (!id) return
    patch(id, (t) => {
      const last = t.steps[t.steps.length - 1]
      if (last?.text === a.text) return t
      const done = t.steps.map((s) => (s.status === 'running' ? { ...s, status: 'done' as const } : s))
      return { ...t, steps: [...done, { ...a, id: crypto.randomUUID(), status: 'running' }] }
    })
  }

  // Keep room at the bottom of the page for the bar, so any row can be scrolled above it.
  useEffect(() => {
    const main = document.querySelector('main')
    if (!main) return
    const before = main.style.paddingBottom
    let observed: Element | null = null
    const ro = new ResizeObserver(() => {
      const bar = document.querySelector('[data-ai-bar]')
      if (bar) main.style.paddingBottom = `${Math.ceil(bar.getBoundingClientRect().height) + 40}px`
    })
    const watch = () => {
      const bar = document.querySelector('[data-ai-bar]')
      if (bar && bar !== observed) {
        if (observed) ro.unobserve(observed)
        ro.observe(bar)
        observed = bar
      }
    }
    watch()
    const mo = new MutationObserver(watch)
    mo.observe(document.body, { childList: true, subtree: true })
    return () => {
      ro.disconnect()
      mo.disconnect()
      main.style.paddingBottom = before
    }
  }, [])

  // The bridge asks before every step; that's where the cursor flies and where saving waits for the person.
  useEffect(
    () =>
      connectStepHooks({
        before: async (step, signal) => {
          const el = targetOf(step)
          addActivity({ kind: 'ui', text: describe(step, el, lastLabel.current) })
          if (el) {
            await cursor.point(el, signal)
            if (!needsPerson(step)) await cursor.click(signal)
          }
          if (step.action === 'setValue') setAgentChanged(true)
        },
        confirm: (step, signal) =>
          new Promise<boolean>((resolve) => {
            const el = targetOf(step)
            const { title, detail } = confirmText(step, el, lastLabel.current)
            const finish = (yes: boolean) => {
              setPending(null)
              if (yes) {
                void cursor.click()
                setAgentChanged(false)
              }
              resolve(yes)
            }
            signal.addEventListener('abort', () => finish(false))
            setPending({ title, detail, answer: finish })
          }),
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  )

  if (!has(P.seriesRead)) return null

  async function ask(question: string) {
    const text = question.trim()
    if (!text || busy) return
    setInput('')
    setBusy(true)
    setLogOpen(true)
    const answerId = crypto.randomUUID()
    const abort = new AbortController()
    turn.current = { id: answerId, abort }
    cursor.begin()
    setTurns((ts) => [
      ...ts,
      { id: crypto.randomUUID(), role: 'user', text, steps: [], startedAt: Date.now() },
      { id: answerId, role: 'assistant', text: '', steps: [], startedAt: Date.now() },
    ])
    const changes = takeObservedChanges()
    const context = `[Stránka: ${window.location.pathname}${changes.length ? `; uživatel mezitím změnil: ${changes.join('; ')}` : ''}]`
    const userMessage: ModelMessage = { role: 'user', content: `${context}\n${text}` }
    try {
      const result = streamText({
        model: assistantModel,
        system: SYSTEM,
        messages: [...history.current, userMessage],
        tools: { ...assistantTools, ...uiTools(abort.signal) },
        stopWhen: stepCountIs(16),
        abortSignal: abort.signal,
        providerOptions: assistantProviderOptions,
      })
      for await (const part of result.fullStream) {
        if (part.type === 'text-delta') patch(answerId, (t) => ({ ...t, text: t.text + part.text }))
        else if (part.type === 'tool-call' && part.toolName === 'findSeries') {
          const q = part.input as FindSeriesInput
          addActivity({ kind: 'search', text: `Hledám v sériích: ${q.search ? quote(q.search) : (FILTER_LABEL[q.filter ?? 'All'] ?? q.filter)}` })
        } else if (part.type === 'tool-call' && (part.toolName === 'snapshot' || part.toolName === 'query'))
          addActivity({ kind: 'look', text: 'Prohlížím stránku' })
        else if (part.type === 'tool-result' && (part.toolName === 'snapshot' || part.toolName === 'query'))
          learnItems(part.output, lastLabel.current)
        else if (part.type === 'error') throw part.error
      }
      history.current = [...history.current, userMessage, ...(await result.response).messages]
      // Show the first thing the answer talks about, so the person sees it on the page without hunting.
      const first = [...(await result.text).matchAll(MENTION)].map((m) => m[2]).find((ref) => mention.exists(ref))
      if (first) setTimeout(() => mention.reveal(first), 300)
      patch(answerId, (t) => ({ ...t, ms: Date.now() - t.startedAt, steps: t.steps.map((s) => ({ ...s, status: 'done' })) }))
    } catch (e) {
      const stopped = abort.signal.aborted
      if (!stopped) console.error('AI assistant error', e)
      patch(answerId, (t) => ({
        ...t,
        ms: Date.now() - t.startedAt,
        steps: t.steps.map((s) => ({ ...s, status: s.status === 'running' ? 'error' : s.status })),
        error: stopped ? 'Zastaveno.' : 'Asistent teď neodpovídá. Zkuste to znovu.',
      }))
    } finally {
      cursor.end()
      turn.current = null
      setBusy(false)
      setPending(null)
      // The field was hidden while the agent worked; give it back so the person can answer straight away.
      requestAnimationFrame(() => inputRef.current?.focus())
    }
  }

  const stop = () => turn.current?.abort.abort()
  const close = () => {
    stop()
    setOpen(false)
  }

  async function undoAgent() {
    await uiHistory.undoSource('agent')
    setAgentChanged(false)
  }

  const current = turns[turns.length - 1]
  const running = busy ? current?.steps.findLast((s) => s.status === 'running') : undefined
  const showLog = turns.length > 0 && logOpen && !busy

  if (!open)
    return (
      <>
        <AgentCursor />
        <div data-agent-hidden className="pointer-events-none fixed inset-x-0 bottom-5 z-40 flex justify-center px-4">
          <UiButton
            data-ai-bar
            type="button"
            onClick={() => {
              setOpen(true)
              requestAnimationFrame(() => inputRef.current?.focus())
            }}
            className="pointer-events-auto inline-flex h-11 cursor-pointer items-center gap-2 rounded-full border border-line bg-surface pr-5 pl-4 text-body text-muted shadow-pop outline-none transition-[scale,color] duration-150 ease-(--ease-out) hover:text-ink active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink motion-reduce:transition-none"
          >
            <Sparkles size={16} aria-hidden className="text-ink" />
            Zeptejte se asistenta nebo řekněte, co je hotové…
          </UiButton>
        </div>
      </>
    )

  return (
    <>
      <AgentCursor />
      <section
        data-agent-hidden
        aria-label="Asistent"
        onKeyDown={(e) => {
          if (e.key === 'Escape' && !busy && !pending) setOpen(false)
        }}
        className="pointer-events-none fixed inset-x-0 bottom-4 z-40 flex justify-center px-4"
      >
        <div
          data-ai-bar
          className={cn(
            'pointer-events-auto flex w-full animate-[ai-bar-in_220ms_var(--ease-out)] flex-col overflow-hidden rounded-2xl border border-line bg-surface shadow-pop transition-[max-width] duration-300 ease-(--ease-out) motion-reduce:animate-none motion-reduce:transition-none',
            busy ? 'max-w-[440px]' : 'max-w-[680px]',
          )}
        >
          {turns.length > 0 && !busy && (
            <div className="flex h-10 shrink-0 items-center gap-1 border-b border-line pr-1.5 pl-4 text-small text-muted">
              <Sparkles size={14} aria-hidden className="text-ink" />
              <span className="font-medium text-ink">Asistent</span>
              <span className="mx-1">·</span>
              <span className="truncate">{busy ? 'pracuje v aplikaci' : 'hotovo, čeká na vás'}</span>
              <span className="ml-auto flex items-center">
                {agentChanged && !busy && (
                  <Button size="sm" variant="ghost" icon={Undo2} onClick={undoAgent} className="text-muted">
                    Vrátit vyplněné
                  </Button>
                )}
                <IconButton
                  icon={ChevronDown}
                  size="sm"
                  aria-label={logOpen ? 'Skrýt konverzaci' : 'Zobrazit konverzaci'}
                  aria-expanded={logOpen}
                  onClick={() => setLogOpen((v) => !v)}
                  className={cn('text-muted transition-[rotate] duration-150', !logOpen && 'rotate-180')}
                />
                <IconButton icon={X} size="sm" aria-label="Zavřít asistenta" onClick={close} className="text-muted" />
              </span>
            </div>
          )}

          {showLog && (
            <div className="flex max-h-[min(42vh,380px)] flex-col">
              <Conversation label="Konverzace s asistentem" className="flex-initial">
                {turns.map((t) => (
                  <Message key={t.id} from={t.role}>
                    {t.role === 'user' ? (
                      <MessageContent from="user">{t.text}</MessageContent>
                    ) : (
                      <>
                        {t.steps.length > 0 && (
                          <Trace>
                            <TraceGroup
                              running={t.ms === undefined}
                              summary={t.ms === undefined ? 'Pracuji…' : `${stepCount(t.steps.length)} · ${seconds(t.ms)}`}
                            >
                              {t.steps.map((s) => (
                                <TraceLine
                                  key={s.id}
                                  icon={s.kind === 'ui' ? MousePointerClick : s.kind === 'look' ? Eye : Search}
                                  status={s.status}
                                  title={s.text}
                                />
                              ))}
                            </TraceGroup>
                          </Trace>
                        )}
                        {t.text && <MessageContent from="assistant">{withMentions(t.text)}</MessageContent>}
                        {t.error && <p className="m-0 text-small text-warn">{t.error}</p>}
                      </>
                    )}
                  </Message>
                ))}
              </Conversation>
            </div>
          )}

          {pending && (
            <div role="alertdialog" aria-label="Potvrďte změnu" className="flex flex-col gap-3 px-4 py-3">
              <div className="flex flex-col gap-0.5">
                <span className="text-small text-muted">Asistent čeká na vaše potvrzení</span>
                <span className="leading-5 font-medium">{pending.title}</span>
                {pending.detail && <span className="text-small leading-5 text-muted">{pending.detail}</span>}
              </div>
              <div className="flex gap-2">
                <Button size="sm" autoFocus onClick={() => pending.answer(true)}>
                  Potvrdit
                </Button>
                <Button size="sm" variant="ghost" onClick={() => pending.answer(false)}>
                  Zrušit
                </Button>
              </div>
            </div>
          )}

          {busy && !pending && (
            <div aria-live="polite" className="flex h-11 shrink-0 items-center gap-2 pr-1.5 pl-4 text-small text-muted">
              <MousePointerClick size={15} strokeWidth={1.75} aria-hidden className="shrink-0" />
              <span className="ai-shimmer min-w-0 flex-1 truncate">{running?.text ?? 'Přemýšlím…'}</span>
              <IconButton type="button" icon={Square} aria-label="Zastavit" variant="ghost" size="sm" onClick={stop} className="rounded-full text-muted" />
            </div>
          )}

          {turns.length === 0 && (
            <div className="px-3 pt-3">
              <Suggestions>
                {SUGGESTIONS.map((s) => (
                  <Suggestion key={s} suggestion={s} onPick={(q) => void ask(q)} />
                ))}
              </Suggestions>
            </div>
          )}

          <form
            hidden={busy}
            className="p-2"
            onSubmit={(e) => {
              e.preventDefault()
              void ask(input)
            }}
          >
            <div className="flex flex-col rounded-xl bg-subtle p-1.5">
              <PromptInputTextarea
                id="ai-input"
                inputRef={inputRef}
                value={input}
                onValueChange={setInput}
                onSubmit={() => void ask(input)}
                placeholder={voice.listening ? 'Poslouchám…' : 'Napište nebo nadiktujte, co potřebujete…'}
                label="Zpráva asistentovi"
              />
              <div className="flex items-center justify-between gap-2 pl-2.5">
                <VoiceInputButton voice={voice} hint="Enter odešle" />
                <PromptInputSubmit disabled={!input.trim()} />
              </div>
            </div>
          </form>
        </div>
      </section>
    </>
  )
}
