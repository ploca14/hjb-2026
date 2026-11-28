import { startTransition, useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { AnimatePresence, cancelFrame, frame, motion, MotionConfig, useReducedMotion } from 'motion/react'
import { BarChart3, CalendarClock, Check, ChevronRight, Database, Gauge, LayoutGrid, MapPin, MessageSquareText, PencilRuler, Plus, Sparkles, Square, Trash2, Users, X, type LucideIcon } from 'lucide-react'
import { Button as UiButton } from '@ui-sdk/react/button'
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from '@ui-sdk/react/collapsible'
import { Dialog, DialogBackdrop, DialogClose, DialogContent, DialogDescription, DialogTitle } from '@ui-sdk/react/dialog'
import { Textarea } from '@ui-sdk/react/textarea'
import { Button, IconButton } from '../../../components/ui/Button'
import { easeOut } from '../../../components/ui/motion'
import { cn } from '../../../lib/cn'
import { Bot } from '../Bot'
import { PromptInputSubmit } from '../elements/prompt-input'
import { Trace, TraceLine } from '../elements/trace'
import { VoiceBeam } from '../elements/voice-beam'
import { useVoiceInput, VoiceInputButton } from '../elements/voice-input'
import '../elements/shimmer.css'
import { widgetApi, type SaveWidget, type WidgetDto } from './api'
import { generateWidget, prefetchSchema, STEPS, type BuiltWidget, type Progress } from './generate'
import { WidgetHtml } from './WidgetCard'

/** A card that exists but isn't on the dashboard: a prepared view or a saved widget. */
export type Available = {
  cardId: string
  title: string
  explanation: string
  widgetId?: number
}

/** Where the preview card was on screen when the user confirmed it; the dashboard flies the new card in from there. */
/**
 * Where the preview was when the user confirmed it, plus a copy of it left on screen (fixed, above the page) while the
 * builder closes and the page scrolls; the dashboard removes the copy when the real card takes off from that spot.
 */
export type StageRect = { left: number; top: number; width: number; height: number; ghost: HTMLElement | null }


/**
 * Starting points, written the way a physician or physicist would ask. Each one is checked against the pack data and
 * built end to end (none is empty, none is about "me", which is empty for most users, none splits by technique, which
 * most courses lack). Each asks for two or three numbers at once, so the result says more than a single count.
 */
const EXAMPLES: { icon: LucideIcon; label: string; request: string }[] = [
  {
    icon: BarChart3,
    label: 'Kde se hromadí série',
    request:
      'Ve kterém kroku teď stojí aktivní série? U každého kroku ukaž, kolik jich je po termínu a kolik z nich začíná ozařovat do 5 dní. Kroky v pořadí workflow, jako pruhy.',
  },
  {
    icon: Users,
    label: 'Kdo má rozdělanou práci',
    request:
      'Kdo má kolik otevřených kroků a kolik z nich je po termínu? Připiš, u kolika pacient začíná do týdne. Deset lidí s nejvíc kroky jako pruhy, nepřevzaté kroky jako poslední řádek.',
  },
  {
    icon: CalendarClock,
    label: 'Začínají a nejsou hotové',
    request:
      'Které série začínají ozařovat do 7 dní a ještě nemají hotové zadání do R&V? Seřaď je podle data zahájení a u každé ukaž aktuální krok, kdo ho má a jestli je po termínu. Stačí prvních 12.',
  },
  {
    icon: LayoutGrid,
    label: 'Zahájení po ozařovačích',
    request:
      'Kolik sérií začíná v příštích 14 dnech na kterém ozařovači a kolik z nich má krok po termínu? Mřížka ozařovač × den, jen ozařovače a dny, kdy něco začíná. V buňce počet zahájení a fialově počet po termínu.',
  },
  {
    icon: MapPin,
    label: 'Lokality a jejich stav',
    request:
      'Které lokality ozařujeme nejčastěji? Tabulka osmi nejčastějších: lokalita, počet kurzů s krátkým pruhem, kolik kurzů je ověřených a kolik sérií s touto lokalitou začíná do 14 dní.',
  },
  {
    icon: Gauge,
    label: 'Jak na tom dnes jsme',
    request:
      'Čtyři čísla: aktivní série, série po termínu, zahájení v příštích 7 dnech a nepřevzaté kroky. U zahájení napiš, kolik z nich ještě nemá hotové R&V, a pod čísla dej podíl sérií v termínu.',
  },
]

const STEP_ICONS: Record<string, LucideIcon> = { [STEPS[0]]: PencilRuler, [STEPS[1]]: Database, [STEPS[2]]: MessageSquareText }
const stepIcon = (label: string): LucideIcon => STEP_ICONS[label] ?? Sparkles

type Running = { progress: Progress[]; startedAt: number; preview: boolean }

type Turn =
  | { role: 'user'; text: string }
  | { role: 'bot'; ok: boolean; text: string; suggestions: string[]; progress: Progress[] }

type Props = {
  open: boolean
  onOpenChange: (open: boolean) => void
  available: Available[]
  /** A saved widget to rebuild from its request. */
  editing: WidgetDto | null
  /** Pixel size the new card will have on the grid, so the preview is exactly what lands there. */
  cardPx: { w: number; h: number }
  /** Grid cells of a new card, for the label. */
  cardCells: { w: number; h: number }
  onAddExisting: (cardId: string) => void
  onSaved: (widget: WidgetDto, isNew: boolean, from: StageRect | null) => void
  onDeleted: (widgetId: number) => void
  /** The builder has finished closing (its fade is over, the page scrolls again). */
  onClosed?: () => void
}

/**
 * „Přidat widget“ as a conversation. The request is typed into a box at the bottom of the screen over a dark scrim.
 * While Gemini builds, the box shrinks into a pill with the working bot; the result appears above as the real card,
 * at the size it will have on the dashboard. Follow-up messages change it („Jako tabulka“); only „Přidat na nástěnku“
 * saves it, and the dashboard then flies the card into its place.
 */
export function WidgetBuilder(props: Props) {
  const [busy, setBusy] = useState(false)
  const [pristine, setPristine] = useState(true)
  const reduce = useReducedMotion()
  // Esc, × or a click outside first folds the composer back into the assistant's pill; the dialog closes when it's there.
  const [closing, setClosing] = useState(false)
  const { open, onOpenChange } = props
  const [wasOpen, setWasOpen] = useState(open)
  if (open !== wasOpen) {
    setWasOpen(open)
    if (open) setClosing(false)
  }
  useEffect(() => {
    if (!open) assistantPill(true)
  }, [open])
  const left = useRef(false)
  useEffect(() => {
    left.current = false
  }, [closing])
  const leave = useCallback(() => {
    if (left.current) return
    left.current = true
    assistantPill(true)
    onOpenChange(false)
  }, [onOpenChange])
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (o) onOpenChange(true)
        else if (reduce) onOpenChange(false)
        else setClosing(true)
      }}
      onOpenChangeComplete={(o) => {
        assistantPill(!o)
        if (!o) props.onClosed?.()
      }}
      // A stray click next to a result must not throw it away; Esc and the close button still close.
      closeOnOutsidePress={!busy && pristine}
    >
      <DialogBackdrop
        className={cn(
          'fixed inset-0 z-50 bg-ink/50',
          // Timed to the composer's morph (pill → box 0.26 s, fold back 0.22 s) with an ease-in-out, so the page dims
          // as the box grows and comes back as it folds. A quick ease-out here finished before the box had moved and,
          // on close, left the big card hanging over an already bright page: that read as a flicker.
          'transition-opacity duration-[220ms] ease-[cubic-bezier(0.645,0.045,0.355,1)] data-starting-style:opacity-0 data-ending-style:opacity-0',
          closing && 'opacity-0 duration-[180ms]',
          'motion-reduce:duration-150',
        )}
      />
      {/* The content spans the screen so the preview and the composer can sit apart; only they take clicks. */}
      <DialogContent
        initialFocus="[data-builder-input]"
        className={cn(
          'pointer-events-none fixed inset-0 z-50 m-0 flex h-dvh max-h-none w-full max-w-none flex-col items-center justify-between',
          'gap-4 border-0 bg-transparent p-4 pb-5 outline-none sm:p-6 sm:pb-5',
          // No fade in: the composer starts as an exact copy of the pill under it, so it's simply there and grows.
          'transition-opacity duration-150 ease-out data-ending-style:opacity-0',
          reduce && 'data-starting-style:opacity-0',
        )}
      >
        {open && <Builder {...props} closing={closing} onLeft={leave} onBusy={setBusy} onPristine={setPristine} />}
      </DialogContent>
    </Dialog>
  )
}

function Builder({
  onOpenChange,
  available,
  editing,
  cardPx,
  cardCells,
  onAddExisting,
  onSaved,
  onDeleted,
  onBusy,
  onPristine,
  closing,
  onLeft,
}: Props & { onBusy: (busy: boolean) => void; onPristine: (pristine: boolean) => void; closing: boolean; onLeft: () => void }) {
  const [draft, setDraft] = useState(editing?.prompt ?? '')
  const [turns, setTurns] = useState<Turn[]>([])
  const [result, setResult] = useState<{ widget: BuiltWidget; html: string } | null>(null)
  const [running, setRunning] = useState<Running | null>(null)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const abort = useRef<AbortController | null>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  // The result shown before the running build, to go back to when it's stopped or fails.
  const before = useRef<{ widget: BuiltWidget; html: string } | null>(null)
  useEffect(() => () => abort.current?.abort(), [])
  useEffect(prefetchSchema, [])
  useEffect(() => {
    onBusy(!!running || saving)
  }, [running, saving, onBusy])
  useEffect(() => {
    onPristine(turns.length === 0)
  }, [turns.length, onPristine])

  // The requests that led to the current result, in order; saved with the widget.
  const requests = turns.filter((t): t is Extract<Turn, { role: 'user' }> => t.role === 'user').map((t) => t.text)

  const run = async (text: string) => {
    text = text.trim()
    if (!text || running) return
    abort.current?.abort()
    const ctrl = new AbortController()
    abort.current = ctrl
    const previous = result ? { requests, widget: result.widget } : undefined
    setSaveError(null)
    setDraft('')
    setTurns((t) => [...t, { role: 'user', text }])
    setRunning({ progress: [], startedAt: Date.now(), preview: false })
    before.current = result
    let progress: Progress[] = []
    const bot = (turn: Omit<Extract<Turn, { role: 'bot' }>, 'role' | 'progress'>) =>
      setTurns((t) => [...t, { role: 'bot', progress, ...turn }])
    try {
      const r = await generateWidget(text, {
        signal: ctrl.signal,
        previous,
        onProgress: (p) => {
          progress = p
          if (!ctrl.signal.aborted) setRunning((s) => s && { ...s, progress: p })
        },
        // The widget passed; show it while Gemini writes the reply.
        onPreview: (preview) => {
          if (ctrl.signal.aborted) return
          setResult(preview)
          setRunning((s) => s && { ...s, preview: true })
        },
      })
      if (ctrl.signal.aborted) return
      if (r.ok) {
        setResult({ widget: r.widget, html: r.html })
        bot({ ok: true, text: r.reply, suggestions: r.suggestions })
      } else bot({ ok: false, text: r.reason, suggestions: r.alternatives })
    } catch (e) {
      if (ctrl.signal.aborted) return
      setResult(before.current)
      bot({ ok: false, text: e instanceof Error ? e.message : 'Widget se nepodařilo vytvořit.', suggestions: [] })
    } finally {
      if (!ctrl.signal.aborted) {
        setRunning(null)
        requestAnimationFrame(() => inputRef.current?.focus())
      }
    }
  }

  // Stop: the request goes back into the box, as if it was never sent.
  const stop = () => {
    abort.current?.abort()
    setRunning(null)
    setResult(before.current)
    setTurns((t) => {
      const last = t.at(-1)
      if (last?.role === 'user') setDraft(last.text)
      return last?.role === 'user' ? t.slice(0, -1) : t
    })
    requestAnimationFrame(() => inputRef.current?.focus())
  }

  const discard = () => {
    setResult(null)
    setTurns([])
    setSaveError(null)
    requestAnimationFrame(() => inputRef.current?.focus())
  }

  const save = async () => {
    if (!result) return
    setSaving(true)
    setSaveError(null)
    const body: SaveWidget = { ...result.widget, prompt: requests.join(' → ').slice(0, 4000) }
    try {
      const saved = editing ? await widgetApi.update(editing.id, body) : await widgetApi.create(body)
      onSaved(saved, !editing, editing ? null : leaveGhost(stageRef.current))
      onOpenChange(false)
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : 'Uložení se nepovedlo.')
    } finally {
      setSaving(false)
    }
  }

  const showStage = !!result || !!running
  const lastBot = turns.findLast((t): t is Extract<Turn, { role: 'bot' }> => t.role === 'bot')

  return (
    <MotionConfig transition={{ duration: 0.25, ease: easeOut }} reducedMotion="user">
      <DialogTitle className="sr-only">{editing ? 'Upravit widget' : 'Nový widget'}</DialogTitle>
      <DialogDescription className="sr-only">
        Popište česky, co chcete na nástěnce vidět. Widget se sestaví z dat aplikace a uvidíte ho jen vy.
      </DialogDescription>

      <div className="flex min-h-0 w-full flex-1 flex-col items-center justify-center">
        <AnimatePresence>
          {showStage && !closing && (
            <Stage
              stageRef={stageRef}
              result={result}
              refining={!!running && !!result && !running.preview}
              cardPx={cardPx}
              cardCells={cardCells}
            />
          )}
        </AnimatePresence>
      </div>

      <Composer
        inputRef={inputRef}
        draft={draft}
        setDraft={setDraft}
        turns={turns}
        running={running}
        hasResult={!!result}
        lastBot={lastBot ?? null}
        saving={saving}
        saveError={saveError}
        editing={!!editing}
        available={turns.length === 0 && !editing ? available : []}
        onRun={run}
        onStop={stop}
        onSave={save}
        onDiscard={discard}
        onAddExisting={onAddExisting}
        onDeleted={onDeleted}
        closing={closing}
        onLeft={onLeft}
      />
    </MotionConfig>
  )
}

/**
 * Springs of the one composer element changing shape. Opening (pill → box) is the big move, so it gets the longest
 * spring and only a hint of bounce: a bigger one overshoots the 680 px box and keeps it settling for ~0.7 s, which
 * reads as wobble, not smoothness. The working pill is a smaller move. Folding back on close is the exit: shorter and
 * without bounce.
 */
const MORPH = {
  box: { type: 'spring', duration: 0.26, bounce: 0.04 },
  pill: { type: 'spring', duration: 0.26, bounce: 0.04 },
  entry: { type: 'spring', duration: 0.26, bounce: 0.04 },
  fold: { type: 'spring', duration: 0.22, bounce: 0 },
} as const

/**
 * The builder grows out of the assistant's pill (same place, same bot), so while it's open the real pill under the
 * scrim is hidden; it's back as soon as the builder starts to close, so the composer fades out over it.
 */
function assistantPill(visible: boolean) {
  if (visible) delete document.documentElement.dataset.widgetBuilder
  else document.documentElement.dataset.widgetBuilder = ''
}

/** A fixed copy of the preview at its place, so the card doesn't vanish while the builder closes. */
function leaveGhost(stage: HTMLElement | null): StageRect | null {
  if (!stage) return null
  const r = stage.getBoundingClientRect()
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  let ghost: HTMLElement | null = null
  if (!reduce) {
    ghost = stage.cloneNode(true) as HTMLElement
    ghost.setAttribute('aria-hidden', 'true')
    ghost.inert = true
    Object.assign(ghost.style, {
      position: 'fixed',
      left: `${r.left}px`,
      top: `${r.top}px`,
      width: `${r.width}px`,
      height: `${r.height}px`,
      margin: '0',
      zIndex: '45',
      pointerEvents: 'none',
      opacity: '1',
      scale: '1',
    })
    document.body.appendChild(ghost)
    // The dashboard removes it when the card takes off; this is only the fallback if that never comes.
    const g = ghost
    window.setTimeout(() => g.remove(), 4000)
  }
  return { left: r.left, top: r.top, width: r.width, height: r.height, ghost }
}

/** The preview: the real card at the size it will have on the dashboard, or its skeleton while the first build runs. */
function Stage({
  stageRef,
  result,
  refining,
  cardPx,
  cardCells,
}: {
  stageRef: RefObject<HTMLDivElement | null>
  result: { widget: BuiltWidget; html: string } | null
  refining: boolean
  cardPx: { w: number; h: number }
  cardCells: { w: number; h: number }
}) {
  return (
    <motion.section
      aria-label="Náhled widgetu"
      aria-busy={refining || !result}
      className="pointer-events-auto flex max-h-full max-w-full flex-col gap-2"
      style={{ width: cardPx.w }}
      initial={{ opacity: 0, y: 12, scale: 0.97 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, scale: 0.97, transition: { duration: 0.15 } }}
    >
      <p className="m-0 flex items-baseline gap-2 text-small text-on-strong">
        <span className="font-semibold">Náhled widgetu</span>
        <span className="opacity-80">
          {result ? `${cardCells.w} × ${cardCells.h} buňky · uvidíte ho jen vy` : 'skládá se…'}
        </span>
      </p>
      <div
        ref={stageRef}
        className={cn(
          'flex min-h-0 flex-col overflow-hidden rounded-lg bg-surface shadow-pop transition-[opacity,scale] duration-300 ease-out motion-reduce:transition-none',
          refining && 'scale-[0.99] opacity-50',
        )}
        style={{ height: cardPx.h, maxHeight: '100%' }}
      >
        <AnimatePresence mode="popLayout" initial={false}>
          {result ? (
            <motion.div
              key={result.html}
              className="flex min-h-0 flex-1 flex-col"
              initial={{ opacity: 0, filter: 'blur(4px)' }}
              animate={{ opacity: 1, filter: 'blur(0px)' }}
              exit={{ opacity: 0, transition: { duration: 0.1 } }}
            >
              <header className="flex items-start gap-2 px-5 pt-4 pb-3">
                <div className="min-w-0 flex-1">
                  <h2 className="m-0 truncate text-h3 font-semibold text-ink">{result.widget.title}</h2>
                  <p className="m-0 mt-0.5 truncate text-small text-muted" title={result.widget.explanation}>
                    {result.widget.explanation}
                  </p>
                </div>
              </header>
              <div className="min-h-0 flex-1 overflow-auto px-5 pb-5">
                <WidgetHtml html={result.html} />
              </div>
            </motion.div>
          ) : (
            <motion.div key="skeleton" exit={{ opacity: 0, transition: { duration: 0.08 } }} className="flex flex-col gap-3 px-5 pt-5" aria-label="Skládám widget">
              {[62, 44, 0, 92, 78, 84, 58, 36].map((w, i) =>
                w === 0 ? (
                  <div key={i} className="h-3" />
                ) : (
                  <div
                    key={i}
                    className={cn('ai-skeleton rounded-sm', i < 2 ? 'h-4' : 'h-3')}
                    style={{ width: `${w}%`, animationDelay: `${i * 80}ms` }}
                  />
                ),
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </motion.section>
  )
}

function Composer({
  inputRef,
  draft,
  setDraft,
  turns,
  running,
  hasResult,
  lastBot,
  saving,
  saveError,
  editing,
  available,
  onRun,
  onStop,
  onSave,
  onDiscard,
  onAddExisting,
  onDeleted,
  closing,
  onLeft,
}: {
  inputRef: RefObject<HTMLTextAreaElement | null>
  draft: string
  setDraft: (v: string) => void
  turns: Turn[]
  running: Running | null
  hasResult: boolean
  lastBot: Extract<Turn, { role: 'bot' }> | null
  saving: boolean
  saveError: string | null
  editing: boolean
  available: Available[]
  onRun: (text: string) => void
  onStop: () => void
  onSave: () => void
  onDiscard: () => void
  onAddExisting: (cardId: string) => void
  onDeleted: (widgetId: number) => void
  closing: boolean
  onLeft: () => void
}) {
  const reduce = useReducedMotion()
  const fresh = turns.length === 0
  // Open for one build only: the next build starts folded.
  const [traceFor, setTraceFor] = useState<number | null>(null)
  const traceOpen = !!running && traceFor === running.startedAt
  // The box and the pill are one element that changes shape, so the eye follows it. It clips only while it changes
  // shape (the outgoing content must not show outside it); settled, the working bot may hop out over its edge.
  // It opens as the assistant's pill (where „Přidat widget“ comes from) and grows into the box on the next frame.
  // 2: the copy is mounted but transparent, because its bot's canvas draws only on the next frame; the real pill right
  // under it shows meanwhile, so nothing blinks. 0: the copy is shown and grows into the box in the same frame.
  const [stage, setStage] = useState<0 | 2>(() => (!reduce && !running ? 2 : 0))
  const entering = stage > 0
  // The real pill sits above the dialog. Once the copy is drawn, the real one goes, or it would stay inside the growing
  // box until the dialog reports it's open.
  useLayoutEffect(() => {
    if (stage < 2) assistantPill(false)
  }, [stage])
  useEffect(() => {
    if (!entering) return
    // One frame: the click's effects run before the first paint, so switching sooner would start the spring before
    // the copy's bot was ever drawn. The form renders in a transition, so building it (chips, textarea, mic) yields to
    // the browser while the real pill still shows; the spring starts as soon as it's committed.
    const id = requestAnimationFrame(() => startTransition(() => setStage(0)))
    return () => cancelAnimationFrame(id)
  }, [entering])
  useEffect(() => {
    if (!entering && !running) inputRef.current?.focus({ preventScroll: true })
  }, [entering, running, inputRef])
  const asEntry = entering || closing
  const shape = asEntry ? 'entry' : running ? 'pill' : 'box'
  const [settled, setSettled] = useState(shape)
  const morphing = !reduce && settled !== shape
  // In case the fold back never reports its end (nothing moved, tab hidden), the dialog still closes.
  useEffect(() => {
    if (!closing) return
    const t = setTimeout(onLeft, 700)
    return () => clearTimeout(t)
  }, [closing, onLeft])
  const voice = useVoiceInput(draft, setDraft)
  // While the shape changes, the form inside stays where it ends up on screen: centred, its bottom on the box's bottom
  // (where the pill was). Left to itself it would ride the growing box's top-left corner, so the clip would uncover it
  // from the left and the whole form would seem to slide in to the right at the end. Read after Motion has written
  // the frame's transforms, so it never lags a frame behind.
  const shellRef = useRef<HTMLDivElement>(null)
  const formRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!morphing) return
    let moved: HTMLDivElement | null = null
    const anchor = () => {
      const shell = shellRef.current
      const form = formRef.current
      const host = form?.parentElement
      if (!shell || !form || !host) return
      moved = form
      const s = shell.getBoundingClientRect()
      const h = host.getBoundingClientRect()
      const x = s.left + (s.width - form.offsetWidth) / 2 - h.left
      const y = s.bottom - 1 - form.offsetHeight - h.top
      form.style.transform = `translate(${x}px, ${y}px)`
    }
    frame.postRender(anchor, true)
    return () => {
      cancelFrame(anchor)
      if (moved) moved.style.transform = ''
    }
  }, [morphing])
  return (
    <div className="pointer-events-auto relative flex w-full shrink-0 justify-center">
      <AnimatePresence>{running && traceOpen && <TracePanel progress={running.progress} />}</AnimatePresence>
      <VoiceBeam
        active={voice.listening}
        className={shape === 'pill' ? 'w-[min(440px,100%)]' : shape === 'entry' ? 'max-w-full' : 'w-[min(680px,100%)]'}
      >
        <motion.div
          ref={shellRef}
          layout
          className={cn('relative w-full border border-line bg-surface text-ink shadow-pop', morphing && 'overflow-hidden')}
          style={{ borderRadius: shape === 'pill' ? 28 : shape === 'entry' ? 22 : 16, opacity: stage === 2 ? 0 : 1 }}
          transition={reduce ? { duration: 0 } : MORPH[closing ? 'fold' : shape]}
          onLayoutAnimationComplete={() => {
            setSettled(shape)
            if (closing) onLeft()
          }}
        >
          <AnimatePresence mode="popLayout" initial={false}>
            {asEntry ? (
              <motion.div
                key="entry"
                layout="position"
                // Shown at once on open (initial={false} above). Folding back it waits until the box is pill-sized
                // (about 120 ms into the 220 ms fold), so the pill's text never floats in a big empty card.
                initial={{ opacity: 0 }}
                animate={{ opacity: 1, transition: { delay: 0.12, duration: 0.08 } }}
                // Gone at once when the box starts growing, so the pill's text never sits in a growing card.
                exit={{ opacity: 0, transition: { duration: 0.05 } }}
              >
                {/* A copy of the assistant's pill, so the builder starts exactly where the eye already is. The bot is
                    the travelling one below; this keeps its place. */}
                <div aria-hidden className="flex h-[42px] items-center gap-2.5 pr-5 pl-2.5 text-body whitespace-nowrap text-muted">
                  <span className="size-[26px] shrink-0" />
                  Zeptejte se asistenta nebo řekněte, co je hotové…
                </div>
              </motion.div>
            ) : running ? (
              <motion.div key="pill" layout="position" initial={{ opacity: 0 }} animate={{ opacity: 1, transition: { delay: 0.08 } }} exit={{ opacity: 0, transition: { duration: 0.08 } }}>
                <Pill running={running} traceOpen={traceOpen} onToggleTrace={() => setTraceFor(traceOpen ? null : running.startedAt)} onStop={onStop} />
              </motion.div>
            ) : (
              <motion.div
                key="box"
                layout="position"
                // The content lands while the box is still settling. Opacity only: a blur on this whole subtree would
                // repaint it on every frame of the morph.
                initial={{ opacity: 0 }}
                animate={{ opacity: 1, transition: { delay: 0.04, duration: 0.12, ease: [0.23, 1, 0.32, 1] } }}
                exit={{ opacity: 0, transition: { duration: 0.06 } }}
              >
                <div ref={formRef}>
                {fresh ? (
                  <header className="flex items-start gap-3 px-5 pt-5">
                    {/* The bot's place: the travelling bot below lands here. */}
                    <span aria-hidden className="size-9 shrink-0" />
                    <div className="min-w-0 flex-1">
                      <p className="m-0 text-h3 font-semibold">{editing ? 'Co na widgetu změnit?' : 'Co chcete na nástěnce vidět?'}</p>
                      <p className="m-0 mt-0.5 text-small text-muted">
                        Popište to vlastními slovy. Umím seznamy, tabulky a grafy z dat aplikace. Widget uvidíte jen vy.
                      </p>
                    </div>
                    <CloseButton />
                  </header>
                ) : (
                  <Chat turns={turns} hasResult={hasResult} saving={saving} onSave={onSave} onDiscard={onDiscard} />
                )}

                {saveError && (
                  <p role="alert" className="m-0 mx-5 mt-3 rounded-md bg-warn-bg px-3 py-2 text-small text-ink">
                    {saveError}
                  </p>
                )}

                <Chips
                  items={
                    fresh
                      ? EXAMPLES.map((e) => ({ icon: e.icon, label: e.label, request: e.request }))
                      : (lastBot?.suggestions ?? []).map((s) => ({ icon: lastBot?.ok ? ChevronRight : Sparkles, label: s, request: s }))
                  }
                  onPick={(r) => (fresh ? (setDraft(r), inputRef.current?.focus()) : onRun(r))}
                />

                {available.length > 0 && <Hidden available={available} onAddExisting={onAddExisting} onDeleted={onDeleted} />}

                <form
                  className="p-2 pt-3"
                  onSubmit={(e) => {
                    e.preventDefault()
                    if (voice.listening) voice.stop()
                    onRun(draft)
                  }}
                >
                  <div className="flex flex-col rounded-xl bg-subtle p-1.5">
                    <Textarea
                      ref={inputRef}
                      data-builder-input=""
                      autoResize
                      submitShortcut="enter"
                      value={draft}
                      onValueChange={(v) => setDraft(v)}
                      onSubmit={() => onRun(draft)}
                      placeholder={
                        voice.listening ? 'Poslouchám…' : fresh ? 'Např. kolik sérií začíná příští týden na kterém ozařovači' : 'Co upravit? Např. „přidej i příští týden“'
                      }
                      aria-label={fresh ? 'Co chcete vidět' : 'Co upravit'}
                      rows={fresh ? 2 : 1}
                      className="max-h-40 min-h-10 resize-none border-0 bg-transparent px-2.5 pt-2 pb-1 text-body leading-5 outline-none placeholder:text-muted"
                    />
                    <div className="flex items-center justify-between gap-2 pl-2.5">
                      <VoiceInputButton voice={voice} hint="Enter odešle · Shift+Enter nový řádek" />
                      <PromptInputSubmit disabled={!draft.trim()} />
                    </div>
                  </div>
                </form>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
          {/* One bot for the pill and the box's header: it travels from the pill's left end up into the header and
              grows, so the eye follows it from the pill into the form (and back on close). Being one element, it
              never mounts a second canvas mid-morph. Hidden in a chat and in the working pill, which has its own. */}
          <motion.div
            layout
            aria-hidden
            className={cn('pointer-events-none absolute size-9', shape === 'entry' ? 'bottom-[3px] left-[5px]' : 'top-5 left-5')}
            initial={false}
            animate={{ scale: shape === 'entry' ? 26 / 36 : 1, opacity: shape === 'entry' || (shape === 'box' && fresh) ? 1 : 0 }}
            transition={reduce ? { duration: 0 } : { ...MORPH[closing ? 'fold' : shape], opacity: { duration: 0.12 } }}
          >
            {/* instant: it stands in for the pill's bot already on screen, so it must not fade in. */}
            <Bot instant size={36} calm={shape === 'entry'} paused={shape === 'pill' || (shape === 'box' && !fresh)} />
          </motion.div>
        </motion.div>
      </VoiceBeam>
    </div>
  )
}

function CloseButton() {
  return (
    <DialogClose
      aria-label="Zavřít"
      className="-mt-1 -mr-1 grid size-8 shrink-0 cursor-pointer place-items-center rounded-md border-0 bg-transparent text-muted outline-none transition-colors duration-150 hover:bg-subtle hover:text-ink focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-ink motion-reduce:transition-none"
    >
      <X aria-hidden size={18} />
    </DialogClose>
  )
}

/** While Gemini builds: the working bot, the current step and the seconds; a click shows every step. */
function Pill({
  running,
  traceOpen,
  onToggleTrace,
  onStop,
}: {
  running: Running
  traceOpen: boolean
  onToggleTrace: () => void
  onStop: () => void
}) {
  const seconds = useSeconds(running.startedAt)
  const label = running.progress.at(-1)?.label ?? STEPS[0]
  const step = Math.max(1, STEPS.indexOf(label as (typeof STEPS)[number]) + 1)
  return (
    <div className="flex h-14 items-center gap-2 px-2" aria-live="polite">
      <UiButton
        aria-expanded={traceOpen}
        aria-controls="builder-trace"
        onClick={onToggleTrace}
        className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-full border-0 bg-transparent py-1 pr-2 pl-0 text-left text-ink outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-ink"
      >
        <Bot state="working" size={44} />
        <span className="flex min-w-0 flex-col">
          <span className="ai-shimmer truncate text-body font-medium">{label}</span>
          <span className="text-caption text-muted tabular-nums">
            Krok {step} ze {STEPS.length} · {seconds} s · {traceOpen ? 'Skrýt postup' : 'Postup'}
          </span>
        </span>
      </UiButton>
      <IconButton icon={Square} aria-label="Zastavit" variant="primary" size="sm" className="rounded-full [&_svg]:fill-current" onClick={onStop} />
    </div>
  )
}

/** Every step of the running build, above the pill. */
function TracePanel({ progress }: { progress: Progress[] }) {
  return (
    <motion.div
      id="builder-trace"
      className="absolute bottom-full left-1/2 mb-2 w-[min(440px,100%)] -translate-x-1/2 rounded-lg bg-surface p-3 shadow-pop"
      initial={{ opacity: 0, y: 6, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: 4, transition: { duration: 0.12 } }}
    >
      <Trace>
        {STEPS.map((s) => {
          const p = progress.findLast((x) => x.label === s)
          return (
            <TraceLine
              key={s}
              icon={stepIcon(s)}
              status={p?.status ?? 'done'}
              title={s}
              description={
                p ? [p.count > 1 ? `${p.count}×` : null, p.status === 'error' ? null : p.detail].filter(Boolean).join(' · ') || undefined : 'čeká'
              }
            />
          )
        })}
      </Trace>
    </motion.div>
  )
}

function useSeconds(since: number) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(t)
  }, [])
  return Math.max(0, Math.round((now - since) / 1000))
}

function Chat({
  turns,
  hasResult,
  saving,
  onSave,
  onDiscard,
}: {
  turns: Turn[]
  hasResult: boolean
  saving: boolean
  onSave: () => void
  onDiscard: () => void
}) {
  const list = useRef<HTMLOListElement>(null)
  useEffect(() => {
    const el = list.current
    if (el) el.scrollTop = el.scrollHeight
  }, [turns.length])
  const lastBotIndex = turns.findLastIndex((t) => t.role === 'bot')
  return (
    <div className="relative">
      <div className="absolute top-3 right-3 z-10">
        <CloseButton />
      </div>
      <ol ref={list} className="m-0 flex max-h-[min(40vh,360px)] list-none flex-col gap-3 overflow-y-auto px-5 pt-5 pb-1" aria-label="Konverzace">
        {turns.map((t, i) =>
          t.role === 'user' ? (
            <li key={i} className="flex justify-end pl-12 first:pr-10">
              <p className="m-0 rounded-2xl rounded-br-sm bg-ink px-3.5 py-2 text-small text-on-strong">{t.text}</p>
            </li>
          ) : (
            <li key={i} className="flex items-start gap-3 pr-6">
              {/* Only the latest answer carries the bot, so one canvas animates. */}
              {i === lastBotIndex ? <Bot size={28} /> : <span className="size-7 shrink-0" />}
              <div className="flex min-w-0 flex-col gap-1.5 pt-0.5">
                <p className="m-0 text-body text-ink">{t.text}</p>
                <HowIDidIt progress={t.progress} />
                {i === lastBotIndex && t.ok && hasResult && (
                  <div className="mt-1 flex items-center gap-2">
                    <Button size="sm" icon={Check} onClick={onSave} disabled={saving}>
                      {saving ? 'Ukládám…' : 'Přidat na nástěnku'}
                    </Button>
                    <Button size="sm" variant="ghost" onClick={onDiscard} disabled={saving}>
                      Zahodit
                    </Button>
                  </div>
                )}
              </div>
            </li>
          ),
        )}
      </ol>
    </div>
  )
}

/** „Jak jsem to spočítal“: the steps of that answer, folded. */
function HowIDidIt({ progress }: { progress: Progress[] }) {
  if (progress.length === 0) return null
  const tries = progress.filter((p) => p.label === STEPS[1]).reduce((n, p) => n + p.count, 0)
  const summary = [
    'Jak jsem to spočítal',
    tries ? `${tries} ${tries === 1 ? 'pokus' : tries < 5 ? 'pokusy' : 'pokusů'} na datech` : null,
  ]
    .filter(Boolean)
    .join(' · ')
  return (
    <Collapsible>
      <CollapsibleTrigger className="group/how flex cursor-pointer items-center gap-1 rounded-sm border-0 bg-transparent p-0 text-caption text-muted outline-none hover:text-ink focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-ink">
        {summary}
        <ChevronRight size={12} aria-hidden className="transition-[rotate] duration-150 group-data-open/how:rotate-90 motion-reduce:transition-none" />
      </CollapsibleTrigger>
      <CollapsiblePanel className="mt-1 ml-1 border-l border-line pl-3">
        <Trace>
          {progress.map((p, i) => (
            <TraceLine
              key={i}
              icon={stepIcon(p.label)}
              status={p.status}
              title={p.label}
              description={[p.count > 1 ? `${p.count}×` : null, p.status === 'error' ? null : p.detail].filter(Boolean).join(' · ') || undefined}
            />
          ))}
        </Trace>
      </CollapsiblePanel>
    </Collapsible>
  )
}

function Chips({ items, onPick }: { items: { icon: LucideIcon; label: string; request: string }[]; onPick: (request: string) => void }) {
  if (items.length === 0) return null
  return (
    <div className="flex flex-wrap gap-2 px-5 pt-3">
      {items.map(({ icon: Icon, label, request }) => (
        <UiButton
          key={label}
          onClick={() => onPick(request)}
          className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border border-line-strong bg-surface px-3 text-small text-ink outline-none transition-[background-color,scale] duration-150 ease-(--ease-out) hover:bg-subtle active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-ink motion-reduce:transition-none"
        >
          <Icon size={14} aria-hidden className="text-muted" />
          {label}
        </UiButton>
      ))}
    </div>
  )
}

/** Cards taken off the dashboard: put one back, or delete a saved widget for good (asks once more). */
function Hidden({
  available,
  onAddExisting,
  onDeleted,
}: {
  available: Available[]
  onAddExisting: (cardId: string) => void
  onDeleted: (widgetId: number) => void
}) {
  const [confirm, setConfirm] = useState<number | null>(null)
  return (
    <Collapsible className="mx-5 mt-3 border-t border-line pt-2">
      <CollapsibleTrigger className="group/hidden flex cursor-pointer items-center gap-1 rounded-sm border-0 bg-transparent p-0 text-small text-ink-2 outline-none hover:text-ink focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-ink">
        <ChevronRight size={14} aria-hidden className="transition-[rotate] duration-150 group-data-open/hidden:rotate-90 motion-reduce:transition-none" />
        Vrátit skrytou kartu ({available.length})
      </CollapsibleTrigger>
      <CollapsiblePanel>
        <ul className="m-0 flex max-h-48 list-none flex-col overflow-y-auto p-0 pt-1">
          {available.map((a) => (
            <li key={a.cardId} className="flex items-center gap-3 border-b border-line py-1.5 last:border-0">
              <div className="min-w-0 flex-1">
                <p className="m-0 truncate text-small font-medium text-ink">{a.title}</p>
                <p className="m-0 truncate text-caption text-muted">{a.explanation}</p>
              </div>
              {confirm === a.widgetId ? (
                <>
                  <span className="text-caption text-ink-2">Smazat natrvalo?</span>
                  <Button size="sm" variant="ghost" onClick={() => setConfirm(null)}>
                    Ponechat
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    className="text-warn"
                    onClick={async () => {
                      await widgetApi.remove(a.widgetId!)
                      setConfirm(null)
                      onDeleted(a.widgetId!)
                    }}
                  >
                    Smazat
                  </Button>
                </>
              ) : (
                <>
                  <Button size="sm" variant="secondary" icon={Plus} onClick={() => onAddExisting(a.cardId)}>
                    Přidat
                  </Button>
                  {a.widgetId != null && (
                    <IconButton icon={Trash2} size="sm" aria-label={`Smazat widget ${a.title}`} onClick={() => setConfirm(a.widgetId!)} />
                  )}
                </>
              )}
            </li>
          ))}
        </ul>
      </CollapsiblePanel>
    </Collapsible>
  )
}
