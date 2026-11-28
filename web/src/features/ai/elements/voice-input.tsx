import { useEffect, useRef, useState } from 'react'
import { Mic, Square } from 'lucide-react'
import { IconButton } from '../../../components/ui/Button'
import { cn } from '../../../lib/cn'
import './shimmer.css'

// Push-to-talk dictation into the prompt through the browser's Web Speech API (Chrome/Edge; Czech).
// Live text (interim and final) goes into the same field, so a misheard name can be fixed by typing.
// It never sends: the person presses Enter or the send button.

// The Web Speech API is not in TypeScript's DOM lib, so only the part we use is typed here.
type SpeechAlternative = { transcript: string }
type SpeechResult = { isFinal: boolean; length: number; [i: number]: SpeechAlternative }
type SpeechResultEvent = { resultIndex: number; results: { length: number; [i: number]: SpeechResult } }
type SpeechErrorEvent = { error: string }
type Recognition = {
  lang: string
  continuous: boolean
  interimResults: boolean
  onresult: ((e: SpeechResultEvent) => void) | null
  onerror: ((e: SpeechErrorEvent) => void) | null
  onend: (() => void) | null
  start: () => void
  stop: () => void
  abort: () => void
}
type RecognitionCtor = new () => Recognition

function recognitionCtor(): RecognitionCtor | undefined {
  if (typeof window === 'undefined') return undefined
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor }
  return w.SpeechRecognition ?? w.webkitSpeechRecognition
}

const ERRORS: Record<string, string> = {
  'not-allowed': 'Mikrofon není povolený. Povolte ho v prohlížeči.',
  'service-not-allowed': 'Mikrofon není povolený. Povolte ho v prohlížeči.',
  'audio-capture': 'Mikrofon se nepodařilo najít.',
  'no-speech': 'Nic jsem neslyšel. Zkuste to znovu.',
  network: 'Rozpoznávání řeči je nedostupné (síť).',
}

export type VoiceInput = {
  supported: boolean
  listening: boolean
  error: string | null
  toggle: () => void
}

/**
 * Dictation for a controlled text field. Speech is appended after the text already in the field.
 * If the field changes from elsewhere while listening (typing, or cleared on send), dictation stops.
 */
export function useVoiceInput(value: string, onChange: (value: string) => void): VoiceInput {
  const [supported] = useState(() => recognitionCtor() !== undefined)
  const [listening, setListening] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const recognition = useRef<Recognition | null>(null)
  const lastWritten = useRef<string | null>(null)
  const latest = useRef({ value, onChange })
  useEffect(() => {
    latest.current = { value, onChange }
  })

  // Someone else changed the text: hand the field back to them.
  useEffect(() => {
    if (!listening || lastWritten.current === null || value === lastWritten.current) return
    const r = recognition.current
    recognition.current = null
    r?.abort()
  }, [value, listening])

  useEffect(() => () => recognition.current?.abort(), [])

  function start() {
    const Ctor = recognitionCtor()
    if (!Ctor) return
    const base = latest.current.value.trimEnd()
    const prefix = base ? `${base} ` : ''
    const r = new Ctor()
    r.lang = 'cs-CZ'
    r.continuous = true
    r.interimResults = true
    r.onresult = (e) => {
      if (recognition.current !== r) return // stopped: late results must not overwrite the user's edit
      let text = ''
      for (let i = 0; i < e.results.length; i++) text += e.results[i][0]?.transcript ?? ''
      const next = prefix + text.trimStart()
      lastWritten.current = next
      latest.current.onChange(next)
    }
    r.onerror = (e) => {
      if (e.error !== 'aborted') setError(ERRORS[e.error] ?? 'Diktování se nepovedlo. Zkuste to znovu.')
    }
    r.onend = () => {
      if (recognition.current === r) recognition.current = null
      lastWritten.current = null
      setListening(false)
    }
    setError(null)
    lastWritten.current = latest.current.value
    recognition.current = r
    try {
      r.start()
      setListening(true)
    } catch {
      recognition.current = null
      setError('Diktování se nepovedlo spustit.')
    }
  }

  function toggle() {
    if (recognition.current) recognition.current.stop()
    else start()
  }

  return { supported, listening, error, toggle }
}

/** Mic toggle for the prompt footer, with the hint (or the listening / error status) next to it. */
export function VoiceInputButton({ voice, hint }: { voice: VoiceInput; hint: string }) {
  const status = voice.error ? (
    <span role="alert" className="text-small text-warn">
      {voice.error}
    </span>
  ) : voice.listening ? (
    <span className="ai-shimmer text-small">Poslouchám…</span>
  ) : (
    <span className="text-small text-muted">{hint}</span>
  )

  if (!voice.supported) return status

  return (
    <div className="-ml-1.5 flex min-w-0 items-center gap-1.5">
      <span className="relative inline-flex">
        <IconButton
          type="button"
          icon={voice.listening ? Square : Mic}
          aria-label={voice.listening ? 'Zastavit diktování' : 'Diktovat'}
          aria-pressed={voice.listening}
          variant={voice.listening ? 'primary' : 'ghost'}
          size="sm"
          onClick={voice.toggle}
          className={cn('rounded-full', !voice.listening && 'text-muted hover:text-ink')}
        />
        {voice.listening && (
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
