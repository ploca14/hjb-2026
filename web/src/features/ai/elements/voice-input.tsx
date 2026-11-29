import { useEffect, useRef, useState } from 'react'
import { Lock, Mic, Square } from 'lucide-react'
import { IconButton } from '../../../components/ui/Button'
import { cn } from '../../../lib/cn'
import { cleanUpDictation } from './dictation-cleanup'
import { prepareDictationContext } from './dictation-context'
import { dictationSupported, loadVocabulary, startDictation, type Dictation, type DictationHandlers, type DictationPhase } from './live-dictation'
import './shimmer.css'

// Dictation into the prompt, live in every browser (see live-dictation.ts). Words appear in the field while the
// person speaks, after the text typed before; a misheard name can be fixed by typing. It never sends: the person
// presses Enter or the send button. When it stops, one quick model pass tidies the text (dictation-cleanup.ts).

export type VoiceInput = {
  supported: boolean
  /** True from the click until the last words are in (including "finishing"). */
  listening: boolean
  phase: DictationPhase | null
  level: number
  error: string | null
  /** The finished transcript is being tidied (fillers, false starts, punctuation); the raw text is in the field. */
  cleaning: boolean
  toggle: () => void
  /** Starts dictation (no-op while busy). `silenceStopMs`: pause before it stops by itself; null = only stop(). */
  start: (opts?: { silenceStopMs?: number | null }) => void
  /** Finishes dictation; the last words still arrive. */
  stop: () => void
}

/**
 * Dictation for a controlled text field. Speech is appended after the text already in the field.
 * If the field changes from elsewhere while listening (typing, or cleared on send), dictation stops.
 */
export function useVoiceInput(value: string, onChange: (value: string) => void): VoiceInput {
  const [supported] = useState(dictationSupported)
  const [phase, setPhase] = useState<DictationPhase | null>(null)
  const [level, setLevel] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [cleaning, setCleaning] = useState(false)
  const cleanup = useRef<AbortController | null>(null)
  const session = useRef<Dictation | null>(null)
  const lastWritten = useRef<string | null>(null)
  /** Every value this dictation wrote: an effect can run after a newer one is out (the Speech API sends many per second). */
  const written = useRef(new Set<string>())
  const latest = useRef({ value, onChange })
  useEffect(() => {
    latest.current = { value, onChange }
  })

  useEffect(() => {
    if (supported) void loadVocabulary() // names ready before the first click
  }, [supported])

  // Someone else changed the text: hand the field back to them.
  useEffect(() => {
    if (phase === null || lastWritten.current === null || value === lastWritten.current || written.current.has(value)) return
    const s = session.current
    session.current = null
    s?.cancel()
  }, [value, phase])

  useEffect(
    () => () => {
      session.current?.cancel()
      cleanup.current?.abort()
    },
    [],
  )

  /** Replaces the dictated part with the tidied text, unless the person has touched the field meanwhile. */
  async function tidy(prefix: string, dictated: string, written: string) {
    const abort = new AbortController()
    cleanup.current = abort
    setCleaning(true)
    const cleaned = await cleanUpDictation(dictated, prefix.trim(), abort.signal) // marks its own timing
    if (cleanup.current !== abort) return
    cleanup.current = null
    setCleaning(false)
    if (cleaned && latest.current.value === written) latest.current.onChange(prefix + cleaned)
  }

  function start(opts?: { silenceStopMs?: number | null }) {
    if (session.current || cleanup.current) return
    const base = latest.current.value.trimEnd()
    const prefix = base ? `${base} ` : ''
    setError(null)
    prepareDictationContext() // the page and the patient list are ready by the time the person stops
    lastWritten.current = latest.current.value
    written.current = new Set()
    let s: Dictation | null = null
    let dictated = ''
    const fake = import.meta.env.DEV ? (window as { __fakeDictation?: string }).__fakeDictation : undefined
    s = (fake ? (h: DictationHandlers) => fakeDictation(fake, h) : startDictation)({
      onText: (text) => {
        if (session.current !== s) return // cancelled: never overwrite the user's edit
        dictated = text
        const next = text ? prefix + text : latest.current.value
        lastWritten.current = next
        if (text) written.current.add(next)
        latest.current.onChange(next)
      },
      onLevel: setLevel,
      onPhase: setPhase,
      onError: setError,
      onEnd: () => {
        const finished = session.current === s // not cancelled by an edit or a send
        if (finished) session.current = null
        const written = lastWritten.current
        lastWritten.current = null
        setPhase(null)
        setLevel(0)
        if (finished && dictated && written !== null) void tidy(prefix, dictated, written)
      },
      silenceStopMs: opts?.silenceStopMs,
    })
    session.current = s
  }

  function stop() {
    session.current?.stop()
  }

  function toggle() {
    if (session.current) stop()
    else start()
  }

  return { supported, listening: phase !== null, phase, level, error, cleaning, toggle, start, stop }
}

/** Dev only: `window.__fakeDictation = '…'` makes the next dictation hear that text, to check the flow without a mic. */
function fakeDictation(text: string, h: DictationHandlers): Dictation {
  let ended = false
  const end = () => {
    if (ended) return
    ended = true
    h.onEnd()
  }
  h.onPhase('live')
  const timer = setTimeout(() => {
    h.onText(text)
    h.onPhase('finishing')
    setTimeout(end, 400)
  }, 800)
  return { stop: () => {}, cancel: () => (clearTimeout(timer), end()) }
}

const STATUS: Record<DictationPhase, string> = {
  starting: 'Připojuji mikrofon…',
  live: 'Poslouchám…',
  recording: 'Nahrávám, přepíšu po zastavení…',
  finishing: 'Dokončuji přepis…',
}

/** Five bars that follow the mic level, so the person sees they are heard. */
function LevelMeter({ level }: { level: number }) {
  return (
    <span aria-hidden className="flex h-4 items-center gap-0.5">
      {[0.5, 0.8, 1, 0.8, 0.5].map((w, i) => (
        <span
          key={i}
          className="w-0.5 rounded-full bg-brand transition-[height] duration-75"
          style={{ height: `${Math.max(3, Math.round(16 * Math.min(1, level * w * 1.6)))}px` }}
        />
      ))}
    </span>
  )
}

/** Mic toggle for the prompt footer, with the hint (or the listening / error status) next to it. */
export function VoiceInputButton({ voice, hint, locked }: { voice: VoiceInput; hint: string; locked?: string }) {
  const status = voice.error ? (
    <span role="alert" className="text-small text-warn">
      {voice.error}
    </span>
  ) : voice.phase ? (
    <span className="flex items-center gap-1.5">
      {(voice.phase === 'live' || voice.phase === 'recording') && <LevelMeter level={voice.level} />}
      {locked && voice.phase !== 'finishing' && <Lock size={13} aria-hidden className="shrink-0 text-brand" />}
      <span className="ai-shimmer text-small">{locked && voice.phase !== 'finishing' ? locked : STATUS[voice.phase]}</span>
    </span>
  ) : voice.cleaning ? (
    <span className="ai-shimmer text-small">Upravuji text…</span>
  ) : (
    <span className="text-small text-muted">{hint}</span>
  )

  if (!voice.supported) return status

  const active = voice.phase === 'live' || voice.phase === 'recording' || voice.phase === 'starting'
  return (
    <div className="-ml-1.5 flex min-w-0 items-center gap-1.5">
      <span className="relative inline-flex">
        <IconButton
          type="button"
          icon={active ? Square : Mic}
          aria-label={active ? 'Zastavit diktování' : 'Diktovat'}
          aria-pressed={voice.listening}
          variant={voice.listening ? 'primary' : 'ghost'}
          size="sm"
          disabled={voice.phase === 'finishing'}
          onClick={voice.toggle}
          className={cn('rounded-full', !voice.listening && 'text-muted hover:text-ink')}
        />
        {active && (
          <span aria-hidden className="pointer-events-none absolute -top-0.5 -right-0.5 flex size-2.5">
            <span className="absolute inline-flex size-full animate-ping rounded-full bg-brand opacity-75 motion-reduce:animate-none" />
            <span className="relative inline-flex size-2.5 rounded-full bg-brand" />
          </span>
        )}
      </span>
      <span aria-live="polite" className="min-w-0 truncate">
        {status}
      </span>
    </div>
  )
}
