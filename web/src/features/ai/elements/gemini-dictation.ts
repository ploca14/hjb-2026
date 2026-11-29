import { generateText } from 'ai'
import { assistantModel, assistantProviderOptions, MODELS } from '../model'
import { describeAiError } from '../errors'
import { FINAL_WAIT_MS, SAMPLE_RATE, type Engine, type EngineHost, type Vocabulary } from './dictation-engine'

// Gemini dictation: the session's PCM streams over our WebSocket relay (/api/ai/google/live, the key stays on the
// server) to the Gemini Live transcription model, and every interim transcript is shown as it arrives.
// Fallback: if the live socket fails, the recording is transcribed once on stop through the generateContent proxy.
// The button always works as long as the AI gateway is up.

const LIVE_MODEL = MODELS.live
const SETUP_TIMEOUT_MS = 5_000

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

/**
 * Transcribes host.pcm from chunk `from` on. `live`: stream to Gemini Live (falls back to a recording if the socket
 * fails); otherwise record and transcribe once on stop.
 */
export function startGeminiEngine(host: EngineHost, opts: { from: number; live: boolean }): Engine {
  const finals: string[] = []
  let interim = ''
  let mode: 'live' | 'fallback' | 'pending' = opts.live ? 'pending' : 'fallback'
  let stopping = false
  let closed = false
  let socket: WebSocket | null = null
  let setupTimer: ReturnType<typeof setTimeout> | undefined
  let finalTimer: ReturnType<typeof setTimeout> | undefined

  const recording = () => host.pcm.slice(opts.from)
  const emit = () => {
    if (!closed) host.text([...finals, interim].join(' '))
  }

  function closeSocket() {
    clearTimeout(setupTimer)
    if (!socket) return
    const s = socket
    socket = null
    s.onopen = s.onmessage = s.onerror = s.onclose = null
    if (s.readyState === WebSocket.OPEN || s.readyState === WebSocket.CONNECTING) s.close(1000)
  }

  function close() {
    closed = true
    clearTimeout(finalTimer)
    closeSocket()
  }

  function done() {
    if (closed) return
    close()
    host.done()
  }

  /** The live socket is gone: keep recording, transcribe everything on stop. */
  function fallBack() {
    if (mode === 'fallback' || closed) return
    mode = 'fallback'
    closeSocket()
    if (stopping) void finishFallback()
    else host.phase('recording')
  }

  async function finishFallback() {
    const chunks = recording()
    if (chunks.length === 0) return done()
    try {
      const t = await transcribeRecording(chunks, await host.vocab)
      if (closed) return
      finals.splice(0, finals.length, t.trim())
      interim = ''
      emit()
      done()
    } catch (e) {
      if (closed) return
      const kind = describeAiError(e).kind
      close()
      host.fail(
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
      const v = await host.vocab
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
        host.phase('live')
        recording().forEach(send) // what was said while connecting (or before the hand-off)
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
        if (stopping) done() // the last segment is in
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
        done()
      } else fallBack()
    }
  }

  function finishLive() {
    socket?.send(JSON.stringify({ realtimeInput: { audioStreamEnd: true } }))
    if (!interim) {
      // Nothing pending: a short grace period for a late segment, then done.
      finalTimer = setTimeout(done, 600)
      return
    }
    finalTimer = setTimeout(() => {
      if (interim) finals.push(interim)
      interim = ''
      emit()
      done()
    }, FINAL_WAIT_MS)
  }

  if (opts.live) openSocket()
  else host.phase('recording')

  return {
    push: send,
    stop() {
      if (stopping || closed) return
      stopping = true
      if (mode === 'live') finishLive()
      else if (mode === 'fallback') void finishFallback()
      // still connecting: setupComplete or the fallback finishes it
    },
    close,
  }
}
