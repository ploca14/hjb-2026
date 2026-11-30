// What the dictation engines (speech-api-dictation.ts, gemini-dictation.ts) share with the session in
// live-dictation.ts. The session owns the mic, the PCM recording, the level meter, silence-stop and the handlers;
// an engine only turns speech into text.

export const SAMPLE_RATE = 16_000
export const CHUNK_SAMPLES = 1_600 // 100 ms per PCM chunk
export const FINAL_WAIT_MS = 2_500 // after stop: how long to wait for the last final transcript
export const SILENCE_LEVEL = 0.012

export type Vocabulary = { steps: string[]; people: string[] }

export type EngineHost = {
  /** The whole recording so far as 16 kHz PCM16, 100 ms per chunk (grows while the mic is on). */
  pcm: Int16Array[]
  vocab: Promise<Vocabulary>
  /** This engine's raw text so far (replaces the previous value). */
  text: (text: string) => void
  phase: (phase: 'live' | 'recording') => void
  /** The last words are in; the session ends. */
  done: () => void
  fail: (message: string) => void
  /**
   * The engine cannot go on: keep `kept` as final text and let Gemini carry on from PCM chunk `from`,
   * live (`live`) or transcribed once on stop.
   */
  handOff: (h: { kept: string[]; from: number; live: boolean }) => void
}

export type Engine = {
  /** A new PCM chunk (already in host.pcm) with its RMS level. */
  push: (chunk: Int16Array, level: number) => void
  /** The person stopped (the mic is off): deliver the last words, then host.done(). */
  stop: () => void
  /** Drop everything; no more host calls. */
  close: () => void
}

/** 16 kHz mono PCM16 chunks as one WAV file. */
export function pcmToWav(chunks: Int16Array[]): Uint8Array {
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
