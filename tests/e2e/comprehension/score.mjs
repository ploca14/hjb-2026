#!/usr/bin/env node
// Comprehension kit, scoring side. No dependencies, no network, no LLM calls.
//
//   node comprehension/score.mjs                         # scores answers/<subject>/*.jsonl (subjects starting with "_" are skipped)
//   node comprehension/score.mjs --dir answers/_examples # scores every subject folder in that directory
//   node comprehension/score.mjs --out my-report.md      # report path (default comprehension/report.md)
//
// first_click: correct when {x, y} lies inside a target box (6 px tolerance); inside a distractor box counts as "chose the
//   distractor" (a wrong answer, reported separately).
// five_second / expectation: correct when the REQUIRED rubric item hits (any of its alternatives); optional items are only
//   reported. squint: correct when the answer names the element design intends to dominate; a miss is informative, the
//   report lists what the subject said dominates instead.
// Alternatives: plain text = substring (whole word when <= 3 chars), "re:..." = regex, on lower-case text without diacritics.
// A "confident wrong" answer is a wrong one with confidence >= 4. Lints (stem overlap, navigation/distractor coverage) are
// printed first. Answers are never shown to subjects: key.json and key-boxes.json hold everything they must not see.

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
const keyAll = JSON.parse(readFileSync(join(HERE, 'key.json'), 'utf8')).cards
const boxesAll = existsSync(join(HERE, 'key-boxes.json')) ? JSON.parse(readFileSync(join(HERE, 'key-boxes.json'), 'utf8')).cards : {}
const questions = new Map()
for (const c of spec.cards) for (const q of c.questions) questions.set(q.id, { ...q, card: c, key: keyAll[c.id][q.id] })

// ---- lints ---------------------------------------------------------------------------------------------------------
const stems = (s) => new Set(norm(s).match(/\p{L}{5,}/gu)?.map((w) => w.slice(0, 5)) ?? [])
const lint = []
for (const c of spec.cards) {
  const ks = Object.values(keyAll[c.id])
  if (!ks.some((k) => k.kind === 'navigation')) lint.push(`${c.id}: no navigation question`)
  if (!ks.some((k) => k.distractors?.length)) lint.push(`${c.id}: no distractor question`)
  for (const q of c.questions) {
    const k = keyAll[c.id][q.id]
    if (k.type !== 'first_click') continue
    const qs = stems(q.text)
    for (const t of k.targets) {
      const label = boxesAll[c.id]?.[t]?.label ?? ''
      const shared = [...stems(label)].filter((s) => qs.has(s))
      if (shared.length) lint.push(`${q.id}: question shares "${shared.join('", "')}" with the label of its target ${t} ("${label}")`)
    }
  }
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
const hit = (text, alt) => (alt.startsWith('re:') ? new RegExp(alt.slice(3), 'u').test(text) : matches(text, alt))
const anyHit = (text, alts) => alts.some((a) => hit(text, a))

function scoreOne(q, a) {
  const conf = Number.isFinite(Number(a.confidence)) ? Number(a.confidence) : null
  const k = q.key
  if (q.type === 'first_click') {
    const boxes = boxesAll[q.card.id]
    const x = Number(a.x)
    const y = Number(a.y)
    if (!Number.isFinite(x) || !Number.isFinite(y)) return { ok: false, conf, detail: 'no valid {x, y}' }
    const near = (names) => names.reduce((best, n) => { const d = dist({ x, y }, boxes[n].box); return d < best.d ? { d, n } : best }, { d: Infinity, n: '' })
    const good = near(k.targets)
    const bad = near(k.distractors ?? [])
    const ok = good.d <= TOLERANCE_PX
    const distractor = !ok && bad.d <= TOLERANCE_PX
    return { ok, distractor, conf, point: { x, y }, detail: `(${x}, ${y}) → ${ok ? `hit "${good.n}"` : distractor ? `DISTRACTOR "${bad.n}"` : `nearest target "${good.n}" ${good.d.toFixed(0)} px away`}` }
  }
  const text = norm(a.text)
  if (q.type === 'squint') {
    const ok = anyHit(text, k.rubric)
    return { ok, conf, text: a.text ?? '', detail: ok ? 'named the intended element' : `intended: ${k.intended}` }
  }
  const ok = anyHit(text, k.required)
  const opt = (k.optional ?? []).map((g) => anyHit(text, g))
  return { ok, conf, text: a.text ?? '', detail: `${ok ? 'required hit' : 'required MISSED'}${opt.length ? `, optional ${opt.filter(Boolean).length}/${opt.length}` : ''}`, opt }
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
  return {
    n,
    pct: n ? Math.round((100 * ok) / n) : 0,
    conf: confs.length ? (confs.reduce((s, c) => s + c, 0) / confs.length).toFixed(1) : '–',
    cw: rows.filter((r) => !r.ok && r.conf != null && r.conf >= CONFIDENT).length,
  }
}
const meanConf = (rows) => {
  const c = rows.map((r) => r.conf).filter((x) => x != null)
  return c.length ? (c.reduce((s, x) => s + x, 0) / c.length).toFixed(2) : '–'
}
const TYPES = ['five_second', 'first_click', 'squint', 'expectation']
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
  out(`|${head.map((_, i) => (i < 2 ? ' --- ' : ' ---: ')).join('|')}|`)
  for (const r of body) out(`| ${r.join(' | ')} |`)
  out()
}
const row = (label, rows) => { const a = agg(rows); return [label, a.n, `${a.pct}%`, a.conf, a.cw] }
const H5 = ['', 'n', '% correct', 'mean conf.', 'confidently wrong']

out('# Comprehension report (v2)')
out()
out(`Subjects: ${subjects.length ? subjects.map((s) => `\`${s}\``).join(', ') : '(none)'} · answers scored: ${results.length} · first-click tolerance ${TOLERANCE_PX} px · confident wrong = wrong with confidence ≥ ${CONFIDENT}.`)
out()
if (lint.length) {
  out(`## Lint warnings (${lint.length})`)
  out()
  for (const l of lint) out(`- ${l}`)
  out()
}
if (!results.length) {
  out('No answers found. Put JSON lines in `answers/<subject>/<card>.jsonl` (see `subject-prompt.md`).')
} else {
  const all = agg(results)
  out(`**Overall: ${all.pct}% correct (${results.filter((r) => r.ok).length}/${all.n}), mean confidence ${all.conf}, confidently wrong ${all.cw}.**`)
  out()
  out('## By question type')
  out()
  table(['type', ...H5.slice(1)], TYPES.map((t) => row(t, results.filter((r) => r.q.type === t))).filter((r) => r[1]))
  const fc = results.filter((r) => r.q.type === 'first_click')
  out('## First clicks: direct vs navigation vs distractor')
  out()
  const withD = fc.filter((r) => r.q.key.distractors?.length)
  const chose = withD.filter((r) => r.distractor).length
  table(['kind', ...H5.slice(1)], [
    row('direct (answer is on screen)', fc.filter((r) => r.q.key.kind === 'direct')),
    row('navigation (goal is on another screen)', fc.filter((r) => r.q.key.kind === 'navigation')),
    row('questions that have a distractor', withD),
  ].filter((r) => r[1]))
  if (withD.length) out(`Chose the distractor: **${chose}/${withD.length}** (${Math.round((100 * chose) / withD.length)}%); other wrong clicks: ${withD.filter((r) => !r.ok && !r.distractor).length}.\n`)

  out('## By screen × question type × persona')
  out()
  out('| screen | type | persona | n | % correct | mean conf. | confidently wrong |')
  out('| --- | --- | --- | ---: | ---: | ---: | ---: |')
  for (const c of spec.cards) for (const t of TYPES) {
    const r = results.filter((x) => x.q.card.id === c.id && x.q.type === t)
    if (r.length) { const a = agg(r); out(`| ${c.screen} (\`${c.id}\`) | ${t} | ${c.persona} | ${a.n} | ${a.pct}% | ${a.conf} | ${a.cw} |`) }
  }
  out()
  out('## By persona')
  out()
  table(['persona', ...H5.slice(1)], [...groupBy(results, (r) => r.q.card.persona)].map(([p, r]) => row(p, r)))
  if (subjects.length > 1) {
    out('## By subject')
    out()
    table(['subject', ...H5.slice(1)], [...groupBy(results, (r) => r.subject)].map(([s, r]) => row(s, r)))
  }

  out('## Calibration')
  out()
  const okRows = results.filter((r) => r.ok)
  const badRows = results.filter((r) => !r.ok)
  table(['', 'n', 'mean confidence'], [
    ['correct answers', okRows.length, meanConf(okRows)],
    ['wrong answers', badRows.length, meanConf(badRows)],
    ...TYPES.filter((t) => results.some((r) => r.q.type === t)).map((t) => [`${t}: correct / wrong`, `${okRows.filter((r) => r.q.type === t).length} / ${badRows.filter((r) => r.q.type === t).length}`, `${meanConf(okRows.filter((r) => r.q.type === t))} / ${meanConf(badRows.filter((r) => r.q.type === t))}`]),
  ])
  out('A good subject is clearly more confident when right than when wrong; a gap near 0 means confidence says nothing.\n')

  out('## Subjects disagree (≥ 2 subjects, mixed correctness, or first clicks > 150 px apart)')
  out()
  const dis = []
  for (const [qid, rows] of groupBy(results, (r) => r.q.id)) {
    if (rows.length < 2) continue
    const mixed = rows.some((r) => r.ok) && rows.some((r) => !r.ok)
    let spread = 0
    if (rows[0].q.type === 'first_click') for (const a of rows) for (const b of rows) if (a.point && b.point) spread = Math.max(spread, Math.hypot(a.point.x - b.point.x, a.point.y - b.point.y))
    if (mixed || spread > 150) dis.push(`- \`${qid}\`: ${rows.filter((r) => r.ok).length}/${rows.length} correct${spread > 150 ? `, clicks up to ${Math.round(spread)} px apart` : ''}`)
  }
  out(dis.length ? dis.join('\n') : 'None.')
  out()

  const cw = results.filter((r) => !r.ok && r.conf != null && r.conf >= CONFIDENT)
  out('## Confidently wrong answers')
  out()
  if (!cw.length) out('None.')
  else {
    out('| subject | question | what they said | confidence |')
    out('| --- | --- | --- | ---: |')
    for (const r of cw) out(`| ${r.subject} | \`${r.q.id}\` | ${r.q.type === 'first_click' ? r.detail : `“${String(r.text).replace(/\|/g, '/').slice(0, 120)}” (${r.detail})`} | ${r.conf} |`)
  }
  out()
  const sq = results.filter((r) => r.q.type === 'squint' && !r.ok)
  out('## Squint misses: what dominates instead')
  out()
  if (!sq.length) out('None: every subject named the intended element.')
  else for (const r of sq) out(`- \`${r.q.id}\` (${r.subject}), intended ${r.q.key.intended}; said: “${String(r.text).replace(/\n/g, ' ')}”`)
  out()
  const misses = results.filter((r) => r.q.type === 'first_click' && !r.ok)
  out('## First-click misses')
  out()
  if (!misses.length) out('None.')
  else for (const r of misses) out(`- **${r.subject}** \`${r.q.id}\`: ${r.detail}, conf ${r.conf ?? '–'}${r.answer.note ? ` — “${r.answer.note}”` : ''}`)
  out()
  out('## Free text for human review (five-second and expectation)')
  out()
  for (const [qid, rows] of groupBy(results.filter((r) => r.q.type === 'five_second' || r.q.type === 'expectation'), (r) => r.q.id)) {
    const q = questions.get(qid)
    out(`### \`${qid}\` — ${q.type}: ${q.key.fact ?? q.key.happens}`)
    out()
    for (const r of rows) {
      out(`- **${r.subject}** ${r.ok ? '✅' : '❌'} ${r.detail}, conf ${r.conf ?? '–'}`)
      out(`  > ${String(r.text).replace(/\n/g, ' ')}`)
    }
    out()
  }
}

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
console.log(md.split('\n## Free text')[0])
console.log(`\nFull report: ${outPath}`)
