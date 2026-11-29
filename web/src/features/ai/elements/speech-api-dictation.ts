import { FINAL_WAIT_MS, SILENCE_LEVEL, type Engine, type EngineHost, type Vocabulary } from './dictation-engine'

// Dictation through the browser's Web Speech API (Czech, continuous, interim results). Chrome ends a session by
// itself after a pause, so it is restarted until the person stops. The constructor existing does not mean it works
// (Electron and Chromium builds without Google keys answer `network` / `service-not-allowed`), so every failure
// hands the rest of the dictation to Gemini (host.handOff) without losing what was said: the session records PCM
// the whole time.

// The Web Speech API is not in TypeScript's DOM lib, so only the part we use is typed here.
type SpeechAlternative = { transcript: string }
type SpeechResult = { isFinal: boolean; length: number; [i: number]: SpeechAlternative }
type SpeechResultEvent = { resultIndex: number; results: { length: number; [i: number]: SpeechResult } }
type SpeechErrorEvent = { error: string }
type Recognition = {
  lang: string
  continuous: boolean
  interimResults: boolean
  maxAlternatives: number
  phrases?: unknown
  onstart: (() => void) | null
  onresult: ((e: SpeechResultEvent) => void) | null
  onerror: ((e: SpeechErrorEvent) => void) | null
  onend: (() => void) | null
  /** Chrome 13x+: recognise this track instead of opening the default mic; older browsers ignore the argument. */
  start: (track?: MediaStreamTrack) => void
  stop: () => void
  abort: () => void
}
type RecognitionCtor = new () => Recognition
type PhraseCtor = new (phrase: string, boost?: number) => unknown

function recognitionCtor(): RecognitionCtor | undefined {
  if (typeof window === 'undefined') return undefined
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor }
  return w.SpeechRecognition ?? w.webkitSpeechRecognition
}

/** Errors that will not go away on this page (no speech service, no Czech): later dictations go straight to Gemini. */
const HARD_ERRORS = new Set(['network', 'service-not-allowed', 'language-not-supported'])
let broken = false
let phrasesBroken = false

/** The browser has a Speech API that has not failed hard on this page yet. */
export function speechApiUsable(): boolean {
  return !broken && recognitionCtor() !== undefined
}

const PHRASE_BOOST = 5 // 0–10
const QUICK_END_MS = 1_000 // a run that ends this fast without a result counts as not working
const SILENT_VOICED_CHUNKS = 50 // 5 s of speech in the mic without a single result: the service is not answering
const STOP_VOICED_CHUNKS = 8 // stopped after 0.8 s of speech and still no result: let Gemini transcribe the recording

/** Contextual biasing (recent Chrome: SpeechRecognitionPhrase + recognition.phrases), when the browser has it. */
function setPhrases(r: Recognition, v: Vocabulary | null) {
  const Phrase = (window as unknown as { SpeechRecognitionPhrase?: PhraseCtor }).SpeechRecognitionPhrase
  if (phrasesBroken || !v || typeof Phrase !== 'function' || !('phrases' in r)) return
  const words = [...new Set([...v.steps, ...v.people])].filter(Boolean)
  if (!words.length) return
  try {
    r.phrases = words.map((w) => new Phrase(w, PHRASE_BOOST))
  } catch {
    phrasesBroken = true
  }
}

/**
 * `track`: the session's mic. Recognising it (instead of letting the browser open the mic again) keeps one capture
 * with the same echo cancellation, and lets a test feed audio through a fake device.
 */
export function startSpeechEngine(host: EngineHost, vocab: Vocabulary | null, track: MediaStreamTrack | null): Engine {
  const Ctor = recognitionCtor()!
  const levels: number[] = []
  const earlier: string[] = [] // finals of earlier runs
  let runFinals: string[] = []
  let interim = ''
  let lastFinalChunk = 0
  let anyResult = false
  let runHadResult = false
  let voiced = 0
  let quickEnds = 0
  let runStartedAt = 0
  let stopping = false
  let closed = false
  let rec: Recognition | null = null
  let finalTimer: ReturnType<typeof setTimeout> | undefined

  const finals = () => [...earlier, ...runFinals]
  const emit = () => {
    if (!closed) host.text([...finals(), interim].join(' '))
  }

  function close() {
    closed = true
    clearTimeout(finalTimer)
    const r = rec
    rec = null
    if (!r) return
    r.onstart = r.onresult = r.onerror = r.onend = null
    try {
      r.abort()
    } catch {
      /* already ended */
    }
  }

  /** Where the speech after the last final starts: back from the final's arrival to the pause that ended it. */
  function resumeAt(): number {
    const min = Math.max(0, lastFinalChunk - 15)
    let i = lastFinalChunk - 1
    while (i >= min && (levels[i] ?? 0) > SILENCE_LEVEL) i-- // the next sentence may have started already
    while (i >= min && (levels[i] ?? 0) <= SILENCE_LEVEL) i-- // to the start of the pause
    return Math.max(min, i + 1)
  }

  /** The Speech API cannot go on: finals stay, Gemini takes the rest of the recording. */
  function giveUp(hard: boolean) {
    if (closed) return
    if (hard) broken = true
    const kept = finals()
    const from = kept.length ? resumeAt() : 0
    close()
    // No final yet: Gemini Live takes over the same session from the first chunk. Later: keep the finals and
    // transcribe the rest from PCM on stop.
    host.handOff({ kept, from, live: kept.length === 0 })
  }

  function finish() {
    if (closed) return
    // Spoke, stopped, and the service never answered: the recording is still there.
    if (!anyResult && voiced >= STOP_VOICED_CHUNKS) return giveUp(false)
    close()
    host.done()
  }

  function run() {
    const r = new Ctor()
    r.lang = 'cs-CZ'
    r.continuous = true
    r.interimResults = true
    r.maxAlternatives = 1
    setPhrases(r, vocab)
    r.onstart = () => {
      if (rec === r) host.phase('live')
    }
    r.onresult = (e) => {
      if (rec !== r) return
      anyResult = runHadResult = true
      const fin: string[] = []
      let im = ''
      for (let i = 0; i < e.results.length; i++) {
        const t = e.results[i][0]?.transcript ?? ''
        if (e.results[i].isFinal) fin.push(t.trim())
        else im += t
      }
      const next = fin.filter(Boolean)
      if (next.length > runFinals.length) lastFinalChunk = host.pcm.length
      runFinals = next
      interim = im.trim()
      emit()
    }
    r.onerror = (e) => {
      if (rec !== r) return
      if (e.error === 'aborted' || e.error === 'no-speech') return // onend restarts
      if (e.error === 'phrases-not-supported') {
        phrasesBroken = true // onend restarts without them
        return
      }
      // not-allowed: if the person denied the mic, the session's own capture reports it (handOff waits for it).
      giveUp(HARD_ERRORS.has(e.error))
    }
    r.onend = () => {
      if (rec !== r) return
      rec = null
      earlier.push(...runFinals)
      runFinals = []
      if (interim) earlier.push(interim) // ended without finalizing the last words
      interim = ''
      emit()
      if (stopping) {
        clearTimeout(finalTimer)
        return finish()
      }
      quickEnds = !runHadResult && performance.now() - runStartedAt < QUICK_END_MS ? quickEnds + 1 : 0
      if (quickEnds >= 3) return giveUp(false)
      run()
    }
    rec = r
    runHadResult = false
    runStartedAt = performance.now()
    try {
      if (track?.readyState === 'live') r.start(track)
      else r.start()
    } catch {
      giveUp(false)
    }
  }

  run()

  return {
    push(_chunk, level) {
      levels[host.pcm.length - 1] = level // index-aligned with host.pcm (the engine may start after the first chunks)
      if (level > SILENCE_LEVEL) voiced++
      if (!anyResult && !stopping && voiced >= SILENT_VOICED_CHUNKS) giveUp(false)
    },
    stop() {
      if (stopping || closed) return
      stopping = true
      if (!rec) return finish()
      rec.stop() // the last final comes before onend
      finalTimer = setTimeout(() => {
        if (closed) return
        earlier.push(...runFinals)
        runFinals = []
        if (interim) earlier.push(interim)
        interim = ''
        emit()
        finish()
      }, FINAL_WAIT_MS)
    },
    close,
  }
}
