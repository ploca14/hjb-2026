#!/usr/bin/env node
// Dictation sample recorder: a tiny dependency-free server for recording Czech test phrases through the same mic
// capture as production dictation. Run: node tests/ai-eval/dictation/recorder.mjs  (PORT=5290 by default)
// Serves recorder.html + phrases.json, GET /status?speaker=XY lists what that speaker already has, POST /save writes
// samples/<speaker>/<phraseId>__<conditions>__<n>.wav plus a sidecar .json.
import http from 'node:http'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const DIR = path.dirname(fileURLToPath(import.meta.url))
const SAMPLES = path.join(DIR, 'samples')
const PORT = Number(process.env.PORT) || 5290
const HOST = '127.0.0.1' // localhost only: the mic needs a secure context, and nothing here should be reachable from outside
const MAX_BODY = 20 * 1024 * 1024 // ~10 min of 16 kHz PCM16

const ENVS = ['ticho', 'ruch']
const MICS = ['notebook', 'sluchatka', 'jiny']

/** Lowercase ASCII letters, digits and dashes only, so a value can't escape samples/ or break the filename format. */
function slug(v, max = 32) {
  return String(v ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, max)
}

/** Resolves inside samples/ or throws. */
function inSamples(...parts) {
  const p = path.resolve(SAMPLES, ...parts)
  if (!p.startsWith(SAMPLES + path.sep)) throw new Error('path outside samples/')
  return p
}

async function phrases() {
  return JSON.parse(await fs.readFile(path.join(DIR, 'phrases.json'), 'utf8'))
}

function send(res, status, body, type = 'application/json; charset=utf-8') {
  res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store' })
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body))
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    req.on('data', (c) => {
      size += c.length
      if (size > MAX_BODY) {
        reject(new Error('body too large'))
        req.destroy()
      } else chunks.push(c)
    })
    req.on('end', () => resolve(Buffer.concat(chunks)))
    req.on('error', reject)
  })
}

/** Checks the WAV is what the page should produce: RIFF/WAVE, PCM, 16 kHz, mono, 16-bit. Returns its duration in ms. */
function checkWav(buf) {
  if (buf.length < 44 || buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') throw new Error('not a WAV')
  const format = buf.readUInt16LE(20), channels = buf.readUInt16LE(22), rate = buf.readUInt32LE(24), bits = buf.readUInt16LE(34)
  if (format !== 1 || channels !== 1 || rate !== 16000 || bits !== 16) throw new Error(`expected PCM 16 kHz mono 16-bit, got fmt=${format} ch=${channels} rate=${rate} bits=${bits}`)
  return Math.round(((buf.length - 44) / 2 / rate) * 1000)
}

async function status(speaker) {
  const s = slug(speaker)
  if (!s) return { speaker: s, done: {} }
  const done = {}
  try {
    for (const f of await fs.readdir(inSamples(s))) {
      if (!f.endsWith('.wav')) continue
      const id = f.split('__')[0]
      done[id] = (done[id] ?? 0) + 1
    }
  } catch (e) {
    if (e.code !== 'ENOENT') throw e
  }
  return { speaker: s, done }
}

async function save(req, url) {
  const q = url.searchParams
  const speaker = slug(q.get('speaker'))
  const phraseId = slug(q.get('phraseId'))
  const env = slug(q.get('env'))
  const mic = slug(q.get('mic'))
  const processing = q.get('processing') === 'off' ? 'off' : 'on'
  if (!speaker) throw new Error('missing speaker')
  if (!ENVS.includes(env)) throw new Error(`env must be one of ${ENVS.join(', ')}`)
  if (!MICS.includes(mic)) throw new Error(`mic must be one of ${MICS.join(', ')}`)
  const phrase = (await phrases()).find((p) => p.id === phraseId)
  if (!phrase) throw new Error(`unknown phraseId ${phraseId}`)

  const wav = await readBody(req)
  const durationMs = checkWav(wav)

  const dir = inSamples(speaker)
  await fs.mkdir(dir, { recursive: true })
  const conditions = `${env}-${mic}-proc${processing}`
  const existing = new Set(await fs.readdir(dir))
  let n = 1
  while (existing.has(`${phraseId}__${conditions}__${n}.wav`)) n++
  const base = `${phraseId}__${conditions}__${n}`
  const meta = { phraseId, reference: phrase.text, speaker, env, mic, processing, durationMs, recordedAt: new Date().toISOString() }
  // wx: never overwrite an existing take
  await fs.writeFile(inSamples(speaker, `${base}.wav`), wav, { flag: 'wx' })
  await fs.writeFile(inSamples(speaker, `${base}.json`), JSON.stringify(meta, null, 2) + '\n', { flag: 'wx' })
  return { file: `samples/${speaker}/${base}.wav`, ...meta }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`)
  try {
    if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/recorder.html'))
      return send(res, 200, await fs.readFile(path.join(DIR, 'recorder.html')), 'text/html; charset=utf-8')
    if (req.method === 'GET' && url.pathname === '/phrases.json') return send(res, 200, await phrases())
    if (req.method === 'GET' && url.pathname === '/status') return send(res, 200, await status(url.searchParams.get('speaker')))
    if (req.method === 'POST' && url.pathname === '/save') {
      const saved = await save(req, url)
      console.log(`saved ${saved.file} (${saved.durationMs} ms)`)
      return send(res, 200, saved)
    }
    send(res, 404, { error: 'not found' })
  } catch (e) {
    send(res, 400, { error: e instanceof Error ? e.message : String(e) })
  }
})

server.listen(PORT, HOST, () => console.log(`Dictation recorder: http://localhost:${PORT}  (samples → ${path.relative(process.cwd(), SAMPLES) || SAMPLES})`))
