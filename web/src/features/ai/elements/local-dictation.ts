import { SAMPLE_RATE, SILENCE_LEVEL, pcmToWav, type Engine, type EngineHost, type Vocabulary } from './dictation-engine'

// Fully local dictation (build with VITE_DICTATION=local): the session's PCM goes as WAV to /api/ai/transcribe, which
// forwards it to a Whisper server on the hospital's own network. No Web Speech API, no Gemini: the audio never leaves
// the hospital. While the person speaks, the audio so far is re-transcribed every few seconds for interim text (one
// request at a time, so a slow CPU just means slower updates); on stop, one final transcription of everything.

const INTERIM_EVERY_MS = 2_500
const INTERIM_MIN_SECONDS = 1.5
const INTERIM_MAX_SECONDS = 60 // beyond this only the final transcription runs: re-sending a long recording would hog the server
const CHUNKS_PER_SECOND = SAMPLE_RATE / 1_600

function prompt(v: Vocabulary): string {
  const words = [...new Set([...v.steps.map((s) => s.toLocaleLowerCase('cs')), ...v.people])].filter(Boolean)
  return words.length ? `Radioterapie, plánování ozařování: ${words.join(', ')}.` : ''
}

async function transcribe(chunks: Int16Array[], v: Vocabulary, signal: AbortSignal): Promise<string> {
  const p = prompt(v)
  const res = await fetch(`/api/ai/transcribe${p ? `?prompt=${encodeURIComponent(p)}` : ''}`, {
    method: 'POST',
    headers: { 'Content-Type': 'audio/wav' },
    body: new Blob([pcmToWav(chunks) as BlobPart], { type: 'audio/wav' }),
    signal,
  })
  if (!res.ok) throw new Error(String(res.status))
  const data = (await res.json()) as { text?: string }
  return (data.text ?? '').trim()
}

export function startLocalEngine(host: EngineHost): Engine {
  let closed = false
  let stopping = false
  let voiced = false
  let sentChunks = 0
  let text = ''
  let inFlight: AbortController | null = null
  host.phase('recording')

  async function interim() {
    if (closed || stopping || inFlight || !voiced) return
    const n = host.pcm.length
    if (n === sentChunks || n < INTERIM_MIN_SECONDS * CHUNKS_PER_SECOND || n > INTERIM_MAX_SECONDS * CHUNKS_PER_SECOND) return
    const ctl = (inFlight = new AbortController())
    sentChunks = n
    try {
      const t = await transcribe(host.pcm.slice(0, n), await host.vocab, ctl.signal)
      if (closed || ctl.signal.aborted) return
      text = t
      host.phase('live')
      host.text(text)
    } catch {
      // An interim that fails is not an error; the final transcription reports one.
    } finally {
      if (inFlight === ctl) inFlight = null
    }
  }
  const timer = setInterval(() => void interim(), INTERIM_EVERY_MS)

  function close() {
    closed = true
    clearInterval(timer)
    inFlight?.abort()
    inFlight = null
  }

  async function finish() {
    inFlight?.abort()
    inFlight = null
    if (!voiced || host.pcm.length === 0) return done()
    const ctl = (inFlight = new AbortController())
    try {
      const t = await transcribe(host.pcm.slice(), await host.vocab, ctl.signal)
      if (closed) return
      text = t
      host.text(text)
      done()
    } catch {
      if (closed) return
      close()
      host.fail('Přepis se nepovedl: server pro lokální přepis řeči neodpovídá. Zkuste to znovu nebo napište text.')
    }
  }

  function done() {
    if (closed) return
    close()
    host.done()
  }

  return {
    push(_chunk, level) {
      if (level > SILENCE_LEVEL) voiced = true
    },
    stop() {
      if (stopping || closed) return
      stopping = true
      void finish()
    },
    close,
  }
}
