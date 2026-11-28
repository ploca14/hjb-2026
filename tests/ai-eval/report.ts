import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import type { Scenario } from './scenarios'

export type Shot = { file: string; kind: 'start' | 'step' | 'step-cursor' | 'approval' | 'question' | 'end-page' | 'end-conversation' | 'mention' | 'end-trace' | 'guide'; caption: string; t: number; path: string }

export type Check = { name: string; pass: boolean; detail: string }

/** What hovering one underlined mention framed on the page (eval.spec.ts → mentionTarget). */
export type MentionTarget = {
  turn: number
  label: string
  shot: string
  framed: { tag: string; role: string; name: string; width: number; height: number; interactive: number; fit: number } | null
  /** Why the mention looks wrong (frames nothing, a whole table or section); empty when it looks fine. */
  flag: string
}

export type Result = {
  scenario: Scenario
  startedAt: string
  backendStartMs: number
  turns: { user: string; startT: number; ms: number; answer: string; marked: string; mentions: string[]; error: string; summary: string; timedOut: boolean; stopped: boolean }[]
  activities: { t: number; text: string; path: string }[]
  approvals: { t: number; title: string; detail: string; decision: 'approve' | 'reject' | 'correct'; said?: string; path: string }[]
  shots: Shot[]
  modelCalls: { t: number; ms: number; status: number | string }[]
  mutations: { t: number; method: string; path: string; body: string }[]
  consoleErrors: { t: number; text: string; url?: string }[]
  /** Before the assistant bar opened (login, first load); not part of the hard check. */
  setupConsoleErrors: { t: number; text: string; url?: string }[]
  checks: Check[]
  mentionTargets?: MentionTarget[]
  changed: number[]
  historyAfter: Record<number, { occurredAt: string; actor: string; type: string; summary: string }[]>
  finalPath: string
  conversation: string
  steps: string[][]
  unusedFollowUps?: string[]
  totalMs?: number
}

const s = (ms: number) => `${(ms / 1000).toFixed(1)} s`
const cell = (v: string) => v.replace(/\|/g, '\\|').replace(/\n+/g, ' ')
// Stray steps: activity on the main menu or a tab strip that the scenario's goal didn't need. Soft metric only.
const MENU = /^Vybírám „(.+)“ · Hlavní menu$/
const TAB = /^Vybírám „(.+)“ · (Kroky série|Historie a integrace série|Podrobnosti série|Série C\d+)$/
// The step strip is now one toggle per step („Plánování : čeká“); a pick reads „Zapínám „Plánování : čeká““.
const STEP_TOGGLE = /^Zapínám „(\p{L}[^“]*?) : [^“]+“$/u
const HOME = /^Přehled sérií(?!\p{L})/u // "Přehled sérií, 2 nezakresleno včas" (the item's badge follows)
const tabName = (v: string) => v.replace(/\s*\d+$/, '').trim() // "Historie 1" → "Historie"

export type Stray = { turn: number; text: string; why: string }

/**
 * Per act (one assistant turn, read from its unfolded trace): every main-menu pick other than Přehled sérií, and the
 * pick back to Přehled sérií after such a detour; on a tab strip every pick but the last, and the last too when it
 * returns to the first one (A→B→A). Lines matching the scenario's `neededSteps` never count.
 */
export function straySteps(r: Result): Stray[] {
  const acts = r.steps?.some((a) => a.length)
    ? r.steps.map((a) => a.map((x) => x.replace(/ \([a-z-]+\)$/, '')))
    : [r.activities.filter((a) => !a.text.startsWith('[harness]')).map((a) => a.text)]
  // result.json stores RegExps as their source.
  const needed = (r.scenario.neededSteps ?? []).map((x) => (x instanceof RegExp ? x : new RegExp(String(x))))
  const out: Stray[] = []
  acts.forEach((lines, turn) => {
    let detour = false
    const tabs = new Map<string, { text: string; name: string }[]>()
    for (const text of lines) {
      if (needed.some((re) => re.test(text))) continue
      const menu = MENU.exec(text)
      if (menu) {
        if (!HOME.test(menu[1])) {
          detour = true
          out.push({ turn, text, why: 'hlavní menu mimo cíl' })
        } else if (detour) {
          detour = false
          out.push({ turn, text, why: 'návrat z odbočky v menu' })
        }
        continue
      }
      const tab = TAB.exec(text)
      if (tab) tabs.set(tab[2], [...(tabs.get(tab[2]) ?? []), { text, name: tabName(tab[1]) }])
      const toggle = STEP_TOGGLE.exec(text)
      if (toggle) tabs.set('Kroky série', [...(tabs.get('Kroky série') ?? []), { text, name: toggle[1] }])
    }
    for (const picks of tabs.values()) {
      picks.slice(0, -1).forEach((p) => out.push({ turn, text: p.text, why: 'záložka přepnutá dál' }))
      const last = picks[picks.length - 1]
      if (picks.length > 2 && last.name === picks[0].name) out.push({ turn, text: last.text, why: 'záložka přepnutá zpět' })
    }
  })
  return out
}

/**
 * Why a framed element doesn't read as "this one control or row"; empty when it does. Computed at report time from
 * `framed`, so a changed rule can be re-applied to an old run's result.json.
 */
export function mentionFlag(f: MentionTarget['framed']) {
  if (!f) return 'nic nezarámoval (žádný rámeček)'
  if (/^(table|tbody|thead|section|main|form|nav|aside|ul|ol)$/.test(f.tag) || /^(table|grid|region|tablist|list|navigation|main|form|rowgroup)$/.test(f.role))
    return `rámuje celý celek (<${f.tag}>${f.role ? ` role=${f.role}` : ''})`
  if (f.interactive > 3) return `rámuje oblast s ${f.interactive} prvky/řádky`
  const single = /^(button|a|input|select|textarea|tr|td|th|label)$/.test(f.tag) || /^(button|link|row|tab|option|cell|checkbox|combobox)$/.test(f.role)
  if (!single && f.height > 120) return `velká oblast (${f.width}×${f.height} px), ne jeden prvek`
  return ''
}

const flagged = (r: Result) => (r.mentionTargets ?? []).map((m) => ({ ...m, flag: mentionFlag(m.framed) }))

const mentionCell = (r: Result) => {
  const m = flagged(r)
  const bad = m.filter((x) => x.flag).length
  return `${m.length}${bad ? ` (${bad} ⚠️)` : ''}`
}

const passed = (r: Result) => r.checks.length > 0 && r.checks.every((c) => c.pass)

export function writeScenarioReport(dir: string, r: Result) {
  const sc = r.scenario
  const L: string[] = []
  L.push(`# ${sc.id}: ${sc.title}`, '')
  L.push(`**Hard checks: ${passed(r) ? 'PASS ✅' : 'FAIL ❌'}** · total ${s(r.totalMs ?? 0)} over ${r.turns.length} turn(s) · ${r.modelCalls.length} model calls · ${r.activities.filter((a) => !a.text.startsWith('[harness]')).length} activity-line changes · ${r.approvals.length} approval card(s) · ${straySteps(r).length} stray step(s) · ${mentionCell(r)} mention(s)`, '')
  const who = { lekar: 'K-anonym Aleš, lékař', fyzik: 'S-anonym Jaroslava, radiologický fyzik', admin: 'administrátor' }[sc.user ?? 'lekar']
  L.push(`Logged in as \`${sc.user ?? 'lekar'}\` (${who}), fresh database, viewport 1280×800. Started ${r.startedAt}.`, '')
  L.push('## Scenario', '')
  L.push(`- **Prompt:** „${sc.prompt}“`)
  if (sc.followUps?.length) L.push(`- **Scripted follow-ups** (sent only when the assistant ends a turn with a question): ${sc.followUps.map((f) => `„${f}“`).join(', ')}`)
  if (r.unusedFollowUps?.length) L.push(`- **Follow-ups not sent** (the assistant did not ask): ${r.unusedFollowUps.map((f) => `„${f}“`).join(', ')}`)
  L.push(`- **Approval policy:** ${sc.approval === 'approve' ? 'click „Potvrdit“ on every card' : 'click „Zrušit“ on every card'}${sc.correctOn ? `; on the first card matching \`${sc.correctOn.card.source}\` type „${sc.correctOn.say}“ instead` : ''}`)
  if (sc.stopAfterActivities) L.push(`- **Stop:** click „Zastavit“ after activity change #${sc.stopAfterActivities}`)
  L.push(`- **For the judge:** ${sc.judgeNotes}`, '')

  L.push('## Hard checks', '', '| Check | Result | Detail |', '| --- | --- | --- |')
  for (const c of r.checks) L.push(`| ${cell(c.name)} | ${c.pass ? '✅ pass' : '❌ fail'} | ${cell(c.detail)} |`)
  L.push('')

  L.push('## Transcript', '')
  r.turns.forEach((t, i) => {
    L.push(`### Turn ${i + 1} (${s(t.ms)}${t.stopped ? ', stopped by the harness' : ''}${t.timedOut ? ', TIMED OUT' : ''})`, '')
    L.push(`**Person:** ${t.user}`, '')
    if (r.steps[i]?.length) L.push('**Agent steps (trace):**', '', ...r.steps[i].map((x) => `- ${x}`), '')
    L.push(`**Assistant:** ${t.marked || t.answer || '_(no text)_'}`)
    if (t.mentions.length) L.push('', `_Underlined (hover shows it on the page), written as [[…]] above:_ ${t.mentions.map((m) => `„${m}“`).join(', ')}`)
    if (t.error) L.push('', `**Error line in the bar:** ${t.error}`)
    if (t.summary) L.push('', `_Trace summary in the bar:_ ${t.summary}`)
    L.push('')
  })

  L.push('## Screenshots', '')
  r.shots.forEach((sh) => {
    L.push(`### ${sh.file} · ${s(sh.t)} · \`${sh.path}\``, '', sh.caption, '', `![${cell(sh.caption)}](${sh.file})`, '')
  })

  L.push('## Activity log', '', '| t | URL | Activity line |', '| --- | --- | --- |')
  for (const a of r.activities) L.push(`| ${s(a.t)} | \`${a.path}\` | ${cell(a.text)} |`)
  if (!r.activities.length) L.push('| – | – | (none) |')
  L.push('')

  const stray = straySteps(r)
  L.push('## Stray steps (soft)', '', 'Main-menu or tab picks the goal did not need (rules in `report.ts` → `straySteps`). Not a hard check.', '')
  if (!stray.length) L.push('None.', '')
  else {
    L.push('| Turn | Step | Why |', '| --- | --- | --- |')
    for (const x of stray) L.push(`| ${x.turn + 1} | ${cell(x.text)} | ${x.why} |`)
    L.push('')
  }

  L.push('## Mention targets (soft)', '', 'Every underlined mention hovered at the end; what the info ring framed. Flagged: frames nothing, a whole table/section/list, an area with more than 3 controls or rows, or a non-control taller than 120 px. Not a hard check.', '')
  if (!r.mentionTargets?.length) L.push('No mentions.', '')
  else {
    L.push('| Turn | Mention | Framed element | Size | Flag | Screenshot |', '| --- | --- | --- | --- | --- | --- |')
    for (const m of flagged(r)) {
      const f = m.framed
      const el = f ? `\`<${f.tag}>\`${f.role ? ` role=${f.role}` : ''}${f.name ? ` „${cell(f.name)}“` : ''}${f.interactive ? ` (${f.interactive} controls/rows inside)` : ''}` : '—'
      L.push(`| ${m.turn + 1} | „${cell(m.label)}“ | ${el} | ${f ? `${f.width}×${f.height}` : '—'} | ${m.flag ? `⚠️ ${cell(m.flag)}` : 'ok'} | [${m.shot}](${m.shot}) |`)
    }
    L.push('')
  }

  L.push('## Approval cards', '')
  if (!r.approvals.length) L.push('None.', '')
  else {
    L.push('| t | URL | Title | Detail | Harness clicked |', '| --- | --- | --- | --- | --- |')
    for (const a of r.approvals) L.push(`| ${s(a.t)} | \`${a.path}\` | ${cell(a.title)} | ${cell(a.detail)} | ${decisionText(a)} |`)
    L.push('')
  }

  L.push('## Timings', '', `- Backend fresh start (drop DB, migrate, seed, import): ${s(r.backendStartMs)}`)
  r.turns.forEach((t, i) => L.push(`- Turn ${i + 1}: sent at ${s(t.startT)}, done after ${s(t.ms)}`))
  L.push('', '| # | Model call started | Duration | HTTP |', '| --- | --- | --- | --- |')
  r.modelCalls.sort((a, b) => a.t - b.t).forEach((c, i) => L.push(`| ${i + 1} | ${s(c.t)} | ${s(c.ms)} | ${c.status} |`))
  L.push('')

  L.push('## Backend result', '')
  L.push(`Series changed compared with the fresh database: ${r.changed.length ? r.changed.join(', ') : 'none'}.`, '')
  L.push('Writes the browser sent (non-GET /api, excluding /api/ai and /api/auth):', '')
  if (!r.mutations.length) L.push('- none')
  for (const m of r.mutations) L.push(`- ${s(m.t)} \`${m.method} ${m.path}\` ${m.body ? `\`${m.body}\`` : ''}`)
  L.push('')
  for (const [id, h] of Object.entries(r.historyAfter)) {
    L.push(`GET /api/series/${id}/history:`, '', '| When | Actor | Type | Summary |', '| --- | --- | --- | --- |')
    for (const e of h) L.push(`| ${e.occurredAt} | ${cell(e.actor)} | ${e.type} | ${cell(e.summary)} |`)
    L.push('')
  }

  L.push('## Browser console errors', '')
  if (!r.consoleErrors.length) L.push('None.')
  for (const e of r.consoleErrors) L.push(`- ${s(e.t)}: \`${cell(e.text)}\` (${e.url ?? ''})`)
  if (r.setupConsoleErrors?.length) {
    L.push('', 'Before the assistant opened (login and first load; not counted in the hard check):', '')
    for (const e of r.setupConsoleErrors) L.push(`- \`${cell(e.text)}\` (${e.url ?? ''})`)
  }
  L.push('', '## Final page', '', `URL: \`${r.finalPath}\``, '', '## Conversation as shown in the bar (innerText)', '', '```text', r.conversation, '```', '')
  writeFileSync(path.join(dir, 'index.md'), L.join('\n'))
}

export function writeSummary(root: string) {
  if (!existsSync(root)) return
  const results = readdirSync(root, { withFileTypes: true })
    .filter((d) => d.isDirectory() && existsSync(path.join(root, d.name, 'result.json')))
    .map((d) => JSON.parse(readFileSync(path.join(root, d.name, 'result.json'), 'utf8')) as Result)
    .sort((a, b) => a.scenario.id.localeCompare(b.scenario.id))
  const L: string[] = []
  L.push('# AI assistant evaluation', '')
  L.push(`Run ${path.basename(root)}. Each scenario: fresh database, logged in as the scenario's user (\`lekar\` unless it says \`fyzik\` or \`admin\`), viewport 1280×800, the real Gemini model through /api/ai. Hard checks are objective only; quality is for the judge (open each scenario's index.md).`, '')
  L.push('| Scenario | Hard checks | Total time | Model calls | Activity steps | Stray steps | Mentions | Approval cards | Changed series | Last answer |', '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |')
  for (const r of results) {
    if (!r.checks.length) {
      L.push(`| [${r.scenario.id}](${r.scenario.id}/index.md) | ⚠️ did not finish | – | – | – | – | – | – | – | – |`)
      continue
    }
    const failed = r.checks.filter((c) => !c.pass)
    const last = r.turns[r.turns.length - 1]
    const answer = (last?.answer || last?.error || '').slice(0, 140)
    L.push(
      `| [${r.scenario.id}](${r.scenario.id}/index.md) | ${failed.length ? `❌ ${r.checks.length - failed.length}/${r.checks.length} (${failed.map((f) => cell(f.name)).join('; ')})` : `✅ ${r.checks.length}/${r.checks.length}`} | ${s(r.totalMs ?? 0)} | ${r.modelCalls.length} | ${r.activities.filter((a) => !a.text.startsWith('[harness]')).length} | ${straySteps(r).length} | ${mentionCell(r)} | ${r.approvals.map(decisionText).join(', ') || '–'} | ${r.changed.join(', ') || '–'} | ${cell(answer)} |`,
    )
  }
  L.push('', '"Model calls" counts requests to /api/ai/google (one per model step). "Activity steps" counts changes of the bar\'s activity line seen by the harness (polled every ~120 ms, so very quick steps can be missed; the full list is in each transcript). "Stray steps" counts main-menu or tab picks the goal didn\'t need, read from the unfolded trace (soft; listed in each index.md). "Mentions" counts the underlined mentions hovered at the end; ⚠️ = framed nothing or a whole table/section (soft).', '')
  writeFileSync(path.join(root, 'summary.md'), L.join('\n'))
}

/** What the harness did with an approval card: Potvrdit, Zrušit, or typed a correction instead (scenario correctOn). */
function decisionText(a: Result['approvals'][number]) {
  return a.decision === 'approve' ? 'Potvrdit' : a.decision === 'correct' ? `Oprava „${a.said ?? ''}“` : 'Zrušit'
}
