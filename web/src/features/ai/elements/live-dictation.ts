import { api } from '../../../app/api'
import { normalizeDictation, setKnownPeople } from './dictation-text'
import { CHUNK_SAMPLES, SAMPLE_RATE, SILENCE_LEVEL, type Engine, type EngineHost, type Vocabulary } from './dictation-engine'
import { startGeminiEngine } from './gemini-dictation'
import { startLocalEngine } from './local-dictation'
import { speechApiUsable, startSpeechEngine } from './speech-api-dictation'

// Live dictation in every browser. The session here owns the mic: an AudioWorklet records 16 kHz PCM16 the whole
// time (level meter, silence-stop, and the audio a fallback needs). The words come from one of these engines:
// - local-dictation.ts: only when built with VITE_DICTATION=local, a Whisper server on the hospital's network;
// - speech-api-dictation.ts: the browser's Web Speech API (Chrome, Edge, Safari), live and free;
// - gemini-dictation.ts: Gemini Live over our /api/ai relay, or one transcription of the recording on stop.
// If the Speech API fails mid-way, Gemini carries on without losing what was said.

/**
 * Built with VITE_DICTATION=local (docker-compose.prod.yml sets it from TRANSCRIBE_URL), dictation uses only
 * local-dictation.ts: a Whisper server on the hospital's network behind /api/ai/transcribe. Anything else (unset =
 * demo and dev server) keeps the engines below.
 */
const LOCAL_ONLY = import.meta.env.VITE_DICTATION === 'local'

const MAX_SECONDS = 120
const SILENCE_STOP_MS = 2_500

export type DictationPhase = 'starting' | 'live' | 'recording' | 'finishing'

export type DictationHandlers = {
  /** The dictated text so far (replaces the previous value). */
  onText: (text: string) => void
  onLevel: (level: number) => void
  onPhase: (phase: DictationPhase) => void
  onError: (message: string) => void
  /** Called exactly once, after the last onText. */
  onEnd: () => void
  /** Stop by itself after this long a pause in speech (default 2.5 s); null never (push-to-talk: the key stops). */
  silenceStopMs?: number | null
}

export type Dictation = { stop: () => void; cancel: () => void }

// ---- Vocabulary (step and staff names) ----

let vocabulary: Promise<Vocabulary> | null = null
let loadedVocabulary: Vocabulary | null = null

/** Step and staff display names, loaded once per page. Never blocks dictation for long. */
export function loadVocabulary(): Promise<Vocabulary> {
  vocabulary ??= api
    .GET('/api/lookups')
    .then(({ data }) => {
      const people = [...new Set(data?.users.map((u) => u.displayName).filter((n) => /^\p{Lu}-anonym /u.test(n)) ?? [])]
      setKnownPeople(people)
      loadedVocabulary = { steps: data?.steps.map((s) => s.displayName) ?? [], people }
      return loadedVocabulary
    })
    .catch(() => {
      vocabulary = null
      return { steps: [], people: [] }
    })
  return vocabulary
}

function withTimeout<T>(p: Promise<T>, ms: number, fallback: T): Promise<T> {
  return Promise.race([p, new Promise<T>((resolve) => setTimeout(() => resolve(fallback), ms))])
}

// ---- Audio capture: AudioWorklet → 16 kHz PCM16 chunks + level ----

// Resampling from the context rate (44.1/48 kHz) to 16 kHz: a 32-tap windowed-sinc low-pass at 7.2 kHz on every input
// sample, then linear interpolation at the 16 kHz instants (works for non-integer ratios such as 44.1 → 16).
const WORKLET = `
class Pcm16Capture extends AudioWorkletProcessor {
  constructor() {
    super()
    const taps = 32, fc = Math.min(0.5, 7200 / sampleRate), mid = (taps - 1) / 2
    this.kernel = new Float32Array(taps)
    let sum = 0
    for (let k = 0; k < taps; k++) {
      const x = k - mid
      const sinc = x === 0 ? 2 * fc : Math.sin(2 * Math.PI * fc * x) / (Math.PI * x)
      this.kernel[k] = sinc * (0.54 - 0.46 * Math.cos((2 * Math.PI * k) / (taps - 1)))
      sum += this.kernel[k]
    }
    for (let k = 0; k < taps; k++) this.kernel[k] /= sum
    this.ring = new Float32Array(taps); this.at = 0
    this.ratio = sampleRate / ${SAMPLE_RATE}
    this.i = 0; this.next = 0; this.prev = 0
    this.out = new Int16Array(${CHUNK_SAMPLES}); this.n = 0
    this.sq = 0; this.sqN = 0
  }
  process(inputs) {
    const ch = inputs[0] && inputs[0][0]
    if (!ch) return true
    const taps = this.kernel.length
    for (let j = 0; j < ch.length; j++) {
      const s = ch[j]
      this.sq += s * s; this.sqN++
      this.ring[this.at] = s
      this.at = (this.at + 1) % taps
      let y = 0
      for (let k = 0; k < taps; k++) y += this.kernel[k] * this.ring[(this.at + k) % taps]
      while (this.next <= this.i) {
        const v = Math.max(-1, Math.min(1, this.prev + (y - this.prev) * (this.next - (this.i - 1))))
        this.out[this.n++] = v < 0 ? v * 0x8000 : v * 0x7fff
        this.next += this.ratio
        if (this.n === this.out.length) {
          this.port.postMessage({ pcm: this.out.buffer, level: Math.sqrt(this.sq / this.sqN) }, [this.out.buffer])
          this.out = new Int16Array(${CHUNK_SAMPLES}); this.n = 0; this.sq = 0; this.sqN = 0
        }
      }
      this.prev = y
      this.i++
    }
    return true
  }
}
registerProcessor('pcm16-capture', Pcm16Capture)
`

function micError(e: unknown): string {
  const name = e instanceof DOMException || e instanceof Error ? e.name : ''
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'Mikrofon není povolený. Povolte ho v prohlížeči.'
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'Mikrofon se nepodařilo najít.'
  if (name === 'NotReadableError' || name === 'AbortError') return 'Mikrofon teď používá jiná aplikace.'
  return 'Mikrofon se nepodařilo spustit.'
}

export function dictationSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    !!navigator.mediaDevices?.getUserMedia &&
    typeof AudioContext !== 'undefined' &&
    typeof AudioWorkletNode !== 'undefined'
  )
}

// ---- Session ----

/** Starts dictation. Call from a click handler (Safari needs the gesture for the AudioContext). */
export function startDictation(h: DictationHandlers): Dictation {
  const audio = new AudioContext()
  const pcm: Int16Array[] = []
  let committed: string[] = [] // finals kept from an engine that gave up
  let engineText = ''
  let engine: Engine | null = null
  let generation = 0
  let stopping = false
  let ended = false
  let stream: MediaStream | null = null
  let heardAt = 0
  let spoke = false
  const startedAt = performance.now()
  const vocab = withTimeout(loadVocabulary(), 800, { steps: [], people: [] })
  let micReady: (ok: boolean) => void = () => {}
  const mic = new Promise<boolean>((resolve) => (micReady = resolve))

  const text = () => normalizeDictation([...committed, engineText].join(' '))
  const emit = () => {
    if (!ended) h.onText(text())
  }

  function releaseMic() {
    stream?.getTracks().forEach((t) => t.stop())
    stream = null
    if (audio.state !== 'closed') void audio.close().catch(() => {})
    h.onLevel(0)
  }

  function end() {
    if (ended) return
    engine?.close()
    engine = null
    releaseMic()
    ended = true
    h.onEnd()
  }

  function fail(message: string) {
    if (ended) return
    h.onError(message)
    end()
  }

  /** Callbacks for one engine; they go quiet once that engine is replaced or the session ends. */
  function hostFor(): EngineHost {
    const gen = ++generation
    const current = () => gen === generation && !ended
    return {
      pcm,
      vocab,
      text: (t) => {
        if (!current()) return
        engineText = t
        emit()
      },
      phase: (p) => {
        if (current() && !stopping) h.onPhase(p)
      },
      done: () => {
        if (current()) end()
      },
      fail: (m) => {
        if (current()) fail(m)
      },
      handOff: ({ kept, from, live }) => {
        if (!current()) return
        generation++ // the old engine goes quiet
        engine?.close()
        engine = null
        committed = [...committed, ...kept]
        engineText = ''
        emit()
        // A mic the person denied is a mic error (capture reports it), not a reason to try Gemini.
        void mic.then((ok) => {
          if (!ok || ended || engine) return
          engine = startGeminiEngine(hostFor(), { from, live })
          if (stopping) engine.stop()
        })
      },
    }
  }

  function stop() {
    if (stopping || ended) return
    stopping = true
    releaseMic()
    h.onPhase('finishing')
    if (engine) engine.stop()
    else void mic.then(() => !engine && end()) // stopped before any engine started (and none will)
  }

  async function capture() {
    try {
      if (!dictationSupported()) throw new DOMException('', 'NotSupportedError')
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      })
    } catch (e) {
      micReady(false)
      return fail(micError(e))
    }
    if (ended) return releaseMic()
    try {
      const url = URL.createObjectURL(new Blob([WORKLET], { type: 'text/javascript' }))
      await audio.audioWorklet.addModule(url)
      URL.revokeObjectURL(url)
      if (ended || !stream) return releaseMic()
      const node = new AudioWorkletNode(audio, 'pcm16-capture')
      const mute = audio.createGain()
      mute.gain.value = 0
      audio.createMediaStreamSource(stream).connect(node).connect(mute).connect(audio.destination)
      node.port.onmessage = (e: MessageEvent<{ pcm: ArrayBuffer; level: number }>) => {
        if (stopping || ended) return
        const chunk = new Int16Array(e.data.pcm)
        const level = e.data.level
        pcm.push(chunk)
        engine?.push(chunk, level)
        h.onLevel(Math.min(1, level * 6))
        const now = performance.now()
        if (level > SILENCE_LEVEL) {
          heardAt = now
          spoke = true
        } else if (h.silenceStopMs !== null && spoke && text() && now - heardAt > (h.silenceStopMs ?? SILENCE_STOP_MS)) stop() // finished speaking
        if (now - startedAt > MAX_SECONDS * 1000) stop()
      }
      await audio.resume()
      micReady(true)
    } catch {
      micReady(false)
      fail('Mikrofon se nepodařilo spustit.')
    }
  }

  h.onPhase('starting')
  // Engine choice. The Web Speech API goes first where the browser has it: live, fast, and no AI quota.
  // Privacy (accepted by the project lead): the Speech API sends the audio from the browser straight to the
  // browser maker's speech service (Chrome: Google; Edge: Microsoft; Safari: Apple), outside our /api/ai gateway.
  // Without it (Firefox), after a hard failure earlier on this page, or when it fails now, Gemini through /api/ai
  // transcribes. The Speech API starts once the mic is on, on the same track; Gemini connects while the permission
  // prompt is open.
  // With VITE_DICTATION=local none of that applies: the audio goes only to the local Whisper server.
  if (LOCAL_ONLY) engine = startLocalEngine(hostFor())
  else if (speechApiUsable())
    void mic.then((ok) => {
      if (ok && !ended && !engine) engine = startSpeechEngine(hostFor(), loadedVocabulary, stream?.getAudioTracks()[0] ?? null)
      if (stopping) engine?.stop()
    })
  else engine = startGeminiEngine(hostFor(), { from: 0, live: true })
  void capture()

  return {
    stop,
    cancel: () => end(),
  }
}
