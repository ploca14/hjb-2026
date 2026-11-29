#!/usr/bin/env node
// Comprehension kit, scoring side. No dependencies, no network, no LLM calls.
//
//   node comprehension/score.mjs                         # scores answers/<subject>/*.jsonl (subjects starting with "_" are skipped)
//   node comprehension/score.mjs --dir answers/_examples # scores every subject folder in that directory
//   node comprehension/score.mjs --out my-report.md      # report path (default comprehension/report.md)
//
// first_click: correct when the {x, y} point lies inside any target box of the question (6 px tolerance).
// five_second / squint: share of rubric items hit (keyword groups, case- and diacritics-insensitive) >= the question's
//   `pass` (default 0.5); the free text is kept in the report for a human to read.
// A "confident wrong" answer is a wrong one with confidence >= 4.

import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const TOLERANCE_PX = 6
const CONFIDENT = 4

const args = process.argv.slice(2)
const opt = (name) => {
  const i = args.indexOf(name)
  return i >= 0 ? args[i + 1] : undefined
}
const explicitDir = opt('--dir')
const answersDir = resolve(explicitDir ?? join(HERE, 'answers'))
const outPath = resolve(opt('--out') ?? join(HERE, 'report.md'))

const norm = (s) =>
  String(s ?? '')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
/** Short alternatives ("1", "lu", "qa") match as whole words so "8" does not hit "2018". */
const matches = (text, alt) => {
  const a = norm(alt).trim()
  if (!a) return false
  return a.length <= 3 ? new RegExp(`(^|[^\\p{L}\\p{N}])${escapeRe(a)}($|[^\\p{L}\\p{N}])`, 'u').test(text) : text.includes(a)
}

const spec = JSON.parse(readFileSync(join(HERE, 'questions.json'), 'utf8'))
const cards = new Map(spec.cards.map((c) => [c.id, c]))
const questions = new Map()
for (const c of spec.cards) for (const q of c.questions) questions.set(q.id, { ...q, card: c })

const targetsCache = new Map()
function targetsOf(cardId) {
  if (!targetsCache.has(cardId)) {
    const f = join(HERE, 'cards', cardId, 'targets.json')
    targetsCache.set(cardId, existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')).targets : null)
  }
  return targetsCache.get(cardId)
}

function listSubjects() {
  if (!existsSync(answersDir)) return []
  return readdirSync(answersDir)
    .filter((n) => statSync(join(answersDir, n)).isDirectory() && (explicitDir || !n.startsWith('_')))
    .sort()
}

function readJsonl(file) {
  const out = []
  const bad = []
  readFileSync(file, 'utf8').split('\n').forEach((line, i) => {
    if (!line.trim()) return
    try {
      out.push(JSON.parse(line))
    } catch {
      bad.push(`${file}:${i + 1}`)
    }
  })
  return { rows: out, bad }
}

function dist(p, b) {
  const dx = Math.max(b.x - p.x, 0, p.x - (b.x + b.width))
  const dy = Math.max(b.y - p.y, 0, p.y - (b.y + b.height))
  return Math.hypot(dx, dy)
}

function scoreOne(q, a) {
  const conf = Number.isFinite(Number(a.confidence)) ? Number(a.confidence) : null
  if (q.type === 'first_click') {
    const boxes = targetsOf(q.card.id)
    const x = Number(a.x)
    const y = Number(a.y)
    if (!boxes || !Number.isFinite(x) || !Number.isFinite(y)) return { ok: false, conf, invalid: true, detail: 'no valid {x, y}' }
    const names = q.targets ?? []
    let best = { d: Infinity, k: '' }
    for (const k of names) {
      const d = dist({ x, y }, boxes[k])
      if (d < best.d) best = { d, k }
    }
    return { ok: best.d <= TOLERANCE_PX, conf, detail: `(${x}, ${y}) → nearest target "${best.k}" ${best.d === 0 ? 'inside' : best.d.toFixed(0) + ' px away'}` }
  }
  const text = norm(a.text)
  const rubric = q.rubric ?? []
  const hits = rubric.map((item) => item.split('|').some((alt) => matches(text, alt)))
  const share = rubric.length ? hits.filter(Boolean).length / rubric.length : 0
  return {
    ok: share >= (q.pass ?? 0.5),
    conf,
    detail: `rubric ${hits.filter(Boolean).length}/${rubric.length}`,
    hits,
    text: a.text ?? '',
  }
}

// ---- collect -------------------------------------------------------------------------------------------------------
const subjects = listSubjects()
const results = [] // one per answered question
const problems = []
const seen = new Map() // subject -> Set(question)
for (const subject of subjects) {
  seen.set(subject, new Set())
  for (const f of readdirSync(join(answersDir, subject)).filter((n) => n.endsWith('.jsonl'))) {
    const { rows, bad } = readJsonl(join(answersDir, subject, f))
    problems.push(...bad.map((b) => `unparseable line ${b}`))
    for (const a of rows) {
      const q = questions.get(a.q)
      if (!q) {
        problems.push(`${subject}/${f}: unknown question "${a.q}"`)
        continue
      }
      if (seen.get(subject).has(q.id)) {
        problems.push(`${subject}/${f}: duplicate answer for ${q.id} (first one counts)`)
        continue
      }
      seen.get(subject).add(q.id)
      results.push({ subject, q, answer: a, ...scoreOne(q, a) })
    }
  }
}

// ---- aggregate -----------------------------------------------------------------------------------------------------
const agg = (rows) => {
  const n = rows.length
  const ok = rows.filter((r) => r.ok).length
  const confs = rows.map((r) => r.conf).filter((c) => c != null)
  const cw = rows.filter((r) => !r.ok && r.conf != null && r.conf >= CONFIDENT).length
  return {
    n,
    pct: n ? Math.round((100 * ok) / n) : 0,
    conf: confs.length ? (confs.reduce((s, c) => s + c, 0) / confs.length).toFixed(1) : '–',
    cw,
  }
}
const TYPES = ['five_second', 'first_click', 'squint']
const groupBy = (rows, key) => {
  const m = new Map()
  for (const r of rows) {
    const k = key(r)
    if (!m.has(k)) m.set(k, [])
    m.get(k).push(r)
  }
  return m
}

const lines = []
const out = (s = '') => lines.push(s)
const table = (head, body) => {
  out(`| ${head.join(' | ')} |`)
  out(`|${head.map((_, i) => (i < 3 ? ' --- ' : ' ---: ')).join('|')}|`)
  for (const r of body) out(`| ${r.join(' | ')} |`)
  out()
}

out('# Comprehension report')
out()
out(`Subjects: ${subjects.length ? subjects.map((s) => `\`${s}\``).join(', ') : '(none)'} · answers scored: ${results.length} · first-click tolerance ${TOLERANCE_PX} px · confident wrong = wrong with confidence ≥ ${CONFIDENT}.`)
out()
if (!results.length) {
  out('No answers found. Put JSON lines in `answers/<subject>/<card>.jsonl` (see `subject-prompt.md`).')
} else {
  const all = agg(results)
  out(`**Overall: ${all.pct}% correct (${results.filter((r) => r.ok).length}/${all.n}), mean confidence ${all.conf}, confidently wrong ${all.cw}.**`)
  out()
  out('## By question type')
  out()
  table(
    ['type', 'n', '% correct', 'mean conf.', 'confidently wrong'],
    TYPES.map((t) => {
      const a = agg(results.filter((r) => r.q.type === t))
      return [t, a.n, `${a.pct}%`, a.conf, a.cw]
    }),
  )
  out('## By screen × question type × persona')
  out()
  const rows = []
  for (const c of spec.cards) {
    for (const t of TYPES) {
      const r = results.filter((x) => x.q.card.id === c.id && x.q.type === t)
      if (!r.length) continue
      const a = agg(r)
      rows.push([`${c.screen} (\`${c.id}\`)`, t, c.persona, a.n, `${a.pct}%`, a.conf, a.cw])
    }
  }
  out('| screen | type | persona | n | % correct | mean conf. | confidently wrong |')
  out('| --- | --- | --- | ---: | ---: | ---: | ---: |')
  for (const r of rows) out(`| ${r.join(' | ')} |`)
  out()
  out('## By persona')
  out()
  table(
    ['persona', 'n', '% correct', 'mean conf.', 'confidently wrong'],
    [...groupBy(results, (r) => r.q.card.persona)].map(([p, r]) => {
      const a = agg(r)
      return [p, a.n, `${a.pct}%`, a.conf, a.cw]
    }),
  )
  if (subjects.length > 1) {
    out('## By subject')
    out()
    table(
      ['subject', 'n', '% correct', 'mean conf.', 'confidently wrong'],
      [...groupBy(results, (r) => r.subject)].map(([s, r]) => {
        const a = agg(r)
        return [s, a.n, `${a.pct}%`, a.conf, a.cw]
      }),
    )
  }

  const cw = results.filter((r) => !r.ok && r.conf != null && r.conf >= CONFIDENT)
  out('## Confidently wrong answers')
  out()
  if (!cw.length) out('None.')
  else {
    out('| subject | question | what they said | confidence |')
    out('| --- | --- | --- | ---: |')
    for (const r of cw) out(`| ${r.subject} | \`${r.q.id}\` | ${r.q.type === 'first_click' ? r.detail : `“${String(r.text).replace(/\|/g, '/').slice(0, 140)}” (${r.detail})`} | ${r.conf} |`)
  }
  out()
  out('## Free text for human review (five-second and squint)')
  out()
  for (const [qid, rows] of groupBy(results.filter((r) => r.q.type !== 'first_click'), (r) => r.q.id)) {
    const q = questions.get(qid)
    out(`### \`${qid}\` — ${q.type}`)
    out()
    out(`Rubric: ${q.rubric.map((x) => `\`${x}\``).join(' · ')} (pass ≥ ${(q.pass ?? 0.5) * 100}%)`)
    out()
    for (const r of rows) {
      const missed = q.rubric.filter((_, i) => !r.hits[i])
      out(`- **${r.subject}** ${r.ok ? '✅' : '❌'} ${r.detail}, conf ${r.conf ?? '–'}${missed.length ? `, missed: ${missed.map((m) => `\`${m}\``).join(' ')}` : ''}`)
      out(`  > ${String(r.text).replace(/\n/g, ' ')}`)
    }
    out()
  }
  const misses = results.filter((r) => r.q.type === 'first_click' && !r.ok)
  out('## First-click misses')
  out()
  if (!misses.length) out('None.')
  else for (const r of misses) out(`- **${r.subject}** \`${r.q.id}\`: ${r.detail}, conf ${r.conf ?? '–'}${r.answer.note ? ` — “${r.answer.note}”` : ''}`)
  out()
}

// coverage + data problems
const missing = []
for (const subject of subjects) for (const q of questions.keys()) if (!seen.get(subject).has(q)) missing.push(`${subject}: ${q}`)
if (missing.length || problems.length) {
  out('## Data problems')
  out()
  if (missing.length) out(`Unanswered questions (${missing.length}): ${missing.slice(0, 12).map((m) => `\`${m}\``).join(', ')}${missing.length > 12 ? ', …' : ''}`)
  for (const p of problems) out(`- ${p}`)
  out()
}

const md = lines.join('\n')
writeFileSync(outPath, md + '\n')
// console: the same tables, minus the long free-text sections
console.log(md.split('\n## Free text')[0])
console.log(`\nFull report: ${outPath}`)
