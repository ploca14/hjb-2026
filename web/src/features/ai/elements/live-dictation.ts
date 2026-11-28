import { generateText } from 'ai'
import { api } from '../../../app/api'
import { assistantModel, assistantProviderOptions } from '../model'
import { normalizeDictation, setKnownPeople } from './dictation-text'
import { describeAiError } from '../errors'

// Live dictation for any browser (Chrome, Edge, Safari, Firefox): the mic goes through an AudioWorklet to 16 kHz
// PCM16, streams over our WebSocket relay (/api/ai/google/live, the key stays on the server) to the Gemini Live
// transcription model, and every interim transcript is shown as it arrives.
// Fallback: if the live socket fails, the same PCM is kept, and on stop the whole recording is transcribed once
// through the generateContent proxy. The button always works as long as the AI gateway is up.

const LIVE_MODEL = 'models/gemini-3.5-transcribe-live'
const SAMPLE_RATE = 16_000
const CHUNK_SAMPLES = 1_600 // 100 ms per realtimeInput message
const SETUP_TIMEOUT_MS = 5_000
const FINAL_WAIT_MS = 2_500 // after stop: how long to wait for the last final transcript
const MAX_SECONDS = 120
const SILENCE_LEVEL = 0.012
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

type Vocabulary = { steps: string[]; people: string[] }
let vocabulary: Promise<Vocabulary> | null = null

/** Step and staff display names, loaded once per page. Never blocks dictation for long. */
export function loadVocabulary(): Promise<Vocabulary> {
  vocabulary ??= api
    .GET('/api/lookups')
    .then(({ data }) => {
      const people = [...new Set(data?.users.map((u) => u.displayName).filter((n) => /^\p{Lu}-anonym /u.test(n)) ?? [])]
      setKnownPeople(people)
      return { steps: data?.steps.map((s) => s.displayName) ?? [], people }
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

function instruction(v: Vocabulary): string {
  const steps = v.steps.length ? v.steps.map((s) => s.toLocaleLowerCase('cs')) : ['konturace', 'plánování', 'ověření', 'zadání do R&V', 'zahájení']
  return [
    'Přepisuj doslova, co člověk česky diktuje do aplikace pro plánování radioterapie. Nic neodpovídej a nic nepřidávej.',
    `Odborné výrazy (piš malými písmeny, jak se ve větě skloňují): ${steps.join(', ')}.`,
    v.people.length
      ? `Jména pracovníků (použij jen pro správný pravopis, když jméno opravdu zazní; samotné křestní jméno nech, jak je): ${v.people.join(', ')}.`
      : '',
  ]
    .filter(Boolean)
    .join('\n')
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

function toBase64(bytes: Uint8Array): string {
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s)
}

function wav(chunks: Int16Array[]): Uint8Array {
  const samples = chunks.reduce((n, c) => n + c.length, 0)
  const out = new Uint8Array(44 + samples * 2)
  const v = new DataView(out.buffer)
  const str = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)))
  str(0, 'RIFF')
  v.setUint32(4, 36 + samples * 2, true)
  str(8, 'WAVEfmt ')
  v.setUint32(16, 16, true)
  v.setUint16(20, 1, true) // PCM
  v.setUint16(22, 1, true) // mono
  v.setUint32(24, SAMPLE_RATE, true)
  v.setUint32(28, SAMPLE_RATE * 2, true)
  v.setUint16(32, 2, true)
  v.setUint16(34, 16, true)
  str(36, 'data')
  v.setUint32(40, samples * 2, true)
  let o = 44
  for (const c of chunks) {
    out.set(new Uint8Array(c.buffer, c.byteOffset, c.byteLength), o)
    o += c.byteLength
  }
  return out
}

async function transcribeRecording(chunks: Int16Array[], v: Vocabulary): Promise<string> {
  const { text } = await generateText({
    model: assistantModel,
    providerOptions: assistantProviderOptions,
    messages: [
      {
        role: 'user',
        content: [
          { type: 'text', text: `${instruction(v)}\nVrať jen přepis nahrávky, bez uvozovek a komentářů. Když je nahrávka tichá, vrať prázdný text.` },
          { type: 'file', data: wav(chunks), mediaType: 'audio/wav' },
        ],
      },
    ],
  })
  return text
}

// ---- Session ----

/** Starts dictation. Call from a click handler (Safari needs the gesture for the AudioContext). */
export function startDictation(h: DictationHandlers): Dictation {
  const audio = new AudioContext()
  const pcm: Int16Array[] = []
  const finals: string[] = []
  let interim = ''
  let mode: 'live' | 'fallback' | 'pending' = 'pending'
  let stopping = false
  let ended = false
  let stream: MediaStream | null = null
  let socket: WebSocket | null = null
  let setupTimer: ReturnType<typeof setTimeout> | undefined
  let finalTimer: ReturnType<typeof setTimeout> | undefined
  let heardAt = 0
  let spoke = false
  const startedAt = performance.now()
  const vocab = withTimeout(loadVocabulary(), 800, { steps: [], people: [] })

  const text = () => normalizeDictation([...finals, interim].join(' '))
  const emit = () => {
    if (!ended) h.onText(text())
  }

  function releaseMic() {
    stream?.getTracks().forEach((t) => t.stop())
    stream = null
    if (audio.state !== 'closed') void audio.close().catch(() => {})
    h.onLevel(0)
  }

  function closeSocket() {
    clearTimeout(setupTimer)
    if (!socket) return
    const s = socket
    socket = null
    s.onopen = s.onmessage = s.onerror = s.onclose = null
    if (s.readyState === WebSocket.OPEN || s.readyState === WebSocket.CONNECTING) s.close(1000)
  }

  function end() {
    if (ended) return
    clearTimeout(finalTimer)
    releaseMic()
    closeSocket()
    ended = true
    h.onEnd()
  }

  function fail(message: string) {
    if (ended) return
    h.onError(message)
    end()
  }

  /** The live socket is gone: keep recording, transcribe everything on stop. */
  function fallBack() {
    if (mode === 'fallback' || ended) return
    mode = 'fallback'
    closeSocket()
    if (stopping) void finishFallback()
    else h.onPhase('recording')
  }

  async function finishFallback() {
    h.onPhase('finishing')
    if (pcm.length === 0) return end()
    try {
      const t = await transcribeRecording(pcm, await vocab)
      finals.splice(0, finals.length, t.trim())
      interim = ''
      emit()
      end()
    } catch (e) {
      const kind = describeAiError(e).kind
      fail(
        kind === 'credit'
          ? 'Přepis se nepovedl: asistentovi došel kredit u poskytovatele AI. Napište text.'
          : kind === 'quota'
            ? 'Přepis se nepovedl: vyčerpaný limit požadavků u poskytovatele AI. Napište text.'
            : 'Přepis se nepovedl. Zkuste to znovu nebo napište text.',
      )
    }
  }

  function send(chunk: Int16Array) {
    if (mode !== 'live' || socket?.readyState !== WebSocket.OPEN) return
    socket.send(JSON.stringify({ realtimeInput: { audio: { data: toBase64(new Uint8Array(chunk.buffer)), mimeType: `audio/pcm;rate=${SAMPLE_RATE}` } } }))
  }

  function openSocket() {
    const url = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/ai/google/live`
    try {
      socket = new WebSocket(url)
    } catch {
      return fallBack()
    }
    const s = socket
    setupTimer = setTimeout(fallBack, SETUP_TIMEOUT_MS)
    s.onopen = async () => {
      const v = await vocab
      if (socket !== s) return
      s.send(
        JSON.stringify({
          setup: {
            model: LIVE_MODEL,
            generationConfig: { responseModalities: ['TEXT'] },
            inputAudioTranscription: { languageCodes: ['cs-CZ'] },
            systemInstruction: { parts: [{ text: instruction(v) }] },
          },
        }),
      )
    }
    s.onmessage = (e) => {
      let m: {
        setupComplete?: unknown
        serverContent?: { interimInputTranscription?: { text?: string }; inputTranscription?: { text?: string } }
      }
      try {
        m = JSON.parse(String(e.data))
      } catch {
        return
      }
      if (m.setupComplete !== undefined) {
        clearTimeout(setupTimer)
        mode = 'live'
        if (!stopping) h.onPhase('live')
        pcm.forEach(send) // what was said while connecting
        if (stopping) finishLive()
        return
      }
      const sc = m.serverContent
      if (sc?.interimInputTranscription?.text !== undefined) {
        interim = sc.interimInputTranscription.text
        emit()
      } else if (sc?.inputTranscription?.text !== undefined) {
        const t = sc.inputTranscription.text.trim()
        if (t) finals.push(t)
        interim = ''
        emit()
        if (stopping) end() // the last segment is in
      }
    }
    s.onerror = () => {} // onclose follows
    s.onclose = () => {
      if (socket !== s) return
      socket = null
      if (stopping && mode === 'live') {
        // Closed after stop: keep whatever was transcribed.
        if (interim) finals.push(interim)
        interim = ''
        emit()
        end()
      } else fallBack()
    }
  }

  function finishLive() {
    h.onPhase('finishing')
    socket?.send(JSON.stringify({ realtimeInput: { audioStreamEnd: true } }))
    if (!interim) {
      // Nothing pending: a short grace period for a late segment, then done.
      finalTimer = setTimeout(() => end(), 600)
      return
    }
    finalTimer = setTimeout(() => {
      if (interim) finals.push(interim)
      interim = ''
      emit()
      end()
    }, FINAL_WAIT_MS)
  }

  function stop() {
    if (stopping || ended) return
    stopping = true
    releaseMic()
    if (mode === 'live') finishLive()
    else if (mode === 'fallback') void finishFallback()
    else h.onPhase('finishing') // still connecting: setupComplete or the fallback finishes it
  }

  async function capture() {
    try {
      if (!dictationSupported()) throw new DOMException('', 'NotSupportedError')
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      })
    } catch (e) {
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
        pcm.push(chunk)
        send(chunk)
        const level = e.data.level
        h.onLevel(Math.min(1, level * 6))
        const now = performance.now()
        if (level > SILENCE_LEVEL) {
          heardAt = now
          spoke = true
        } else if (h.silenceStopMs !== null && spoke && text() && now - heardAt > (h.silenceStopMs ?? SILENCE_STOP_MS)) stop() // finished speaking
        if (now - startedAt > MAX_SECONDS * 1000) stop()
      }
      await audio.resume()
    } catch {
      fail('Mikrofon se nepodařilo spustit.')
    }
  }

  h.onPhase('starting')
  openSocket() // connect while the mic permission prompt is open
  void capture()

  return {
    stop,
    cancel: () => end(),
  }
}
