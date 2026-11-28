import { expect, test, type Page } from '@playwright/test'
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { scenarios, type Scenario } from './scenarios'
import { freshBackend, stopBackend } from './stack'
import { writeScenarioReport, writeSummary, type MentionTarget, type Result, type Shot } from './report'

const PASSWORD = 'Demo123!'
const TIME_LIMIT_MS = 90_000 // hard check: the scenario's turns finish within this
const TURN_CAP_MS = 150_000 // the harness presses Zastavit after this, so a hung turn can't block the run

const stamp = process.env.EVAL_STAMP ?? new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')
const outRoot = path.resolve(import.meta.dirname, 'out', stamp)
const only = process.env.EVAL_ONLY?.split(',').map((s) => s.trim())

// Default mode: a scenario that throws doesn't stop the others. The summary is rebuilt from result.json files.
test.afterAll(async () => {
  await stopBackend()
  writeSummary(outRoot)
})

type BarState = {
  formHidden: boolean
  activity: string | null
  pending: { title: string; detail: string } | null
  stopVisible: boolean
}

/** What the bar shows right now (AiAssistant.tsx): the activity line, the approval card, whether a turn runs. */
function readBar(): BarState {
  const bar = document.querySelector('section[aria-label="Asistent"]')
  const dlg = bar?.querySelector('[role=alertdialog]')
  const spans = dlg ? Array.from(dlg.querySelectorAll(':scope > div:first-child > span')).map((s) => s.textContent ?? '') : []
  return {
    formHidden: !!bar?.querySelector('form')?.hidden,
    activity: bar?.querySelector('[aria-live="polite"] .ai-shimmer')?.textContent ?? null,
    pending: dlg ? { title: spans[1] ?? '', detail: spans[2] ?? '' } : null,
    stopVisible: !!bar?.querySelector('button[aria-label="Zastavit"]'),
  }
}

/** The last assistant message: answer with underlined mentions as [[text]], error line, trace summary. */
function readLastAnswer() {
  const msgs = document.querySelectorAll('section[aria-label="Asistent"] [data-from="assistant"]')
  const last = msgs[msgs.length - 1]
  if (!last) return { answer: '', marked: '', mentions: [] as string[], error: '', summary: '' }
  const content = last.querySelector(':scope > div.whitespace-pre-wrap')
  let marked = ''
  const mentions: string[] = []
  content?.childNodes.forEach((n) => {
    if (n.nodeName === 'BUTTON') {
      mentions.push(n.textContent ?? '')
      marked += `[[${n.textContent}]]`
    } else marked += n.textContent ?? ''
  })
  return {
    answer: content?.textContent ?? '',
    marked,
    mentions,
    error: last.querySelector('p.text-warn')?.textContent ?? '',
    summary: last.querySelector('button span.truncate')?.textContent ?? '',
  }
}

/**
 * What the hovered mention's info ring frames (cursor.tsx draws it as a fixed overlay with the element's box): the
 * page element under the ring whose box matches it best, with its tag, role, name, size and how many controls or rows
 * it holds. `fit` is the summed pixel difference between the ring and that element (0 = exact).
 */
function mentionTarget() {
  const ring = document.querySelector<HTMLElement>('[data-agent-hidden] div[class*="ai-mention"]')
  if (!ring) return null
  const b = ring.getBoundingClientRect()
  const candidates = document
    .elementsFromPoint(b.left + b.width / 2, b.top + b.height / 2)
    .filter((e) => !e.closest('[data-agent-hidden]') && !e.closest('section[aria-label="Asistent"]') && e !== document.documentElement && e !== document.body)
  let best: Element | null = null
  let fit = Infinity
  for (const e of candidates) {
    const r = e.getBoundingClientRect()
    const d = Math.abs(r.left - b.left) + Math.abs(r.top - b.top) + Math.abs(r.width - b.width) + Math.abs(r.height - b.height)
    if (d < fit) [best, fit] = [e, d]
  }
  if (!best) return { tag: '?', role: '', name: '', width: Math.round(b.width), height: Math.round(b.height), interactive: 0, fit: -1 }
  const r = best.getBoundingClientRect()
  const implicit: Record<string, string> = { TABLE: 'table', TR: 'row', BUTTON: 'button', A: 'link', SECTION: 'region', NAV: 'navigation', FORM: 'form', UL: 'list', MAIN: 'main' }
  const name = (best.getAttribute('aria-label') ?? (best as HTMLElement).innerText ?? '').replace(/\s+/g, ' ').trim()
  return {
    tag: best.tagName.toLowerCase(),
    role: best.getAttribute('role') ?? implicit[best.tagName] ?? '',
    name: name.length > 80 ? name.slice(0, 80) + '…' : name,
    width: Math.round(r.width),
    height: Math.round(r.height),
    interactive: best.querySelectorAll('button, a[href], input, select, textarea, tr, [role=tab], [role=row], [role=option]').length,
    fit: Math.round(fit),
  }
}

/** Why a framed element doesn't read as "this one control or row"; empty when it does. */
function mentionFlag(f: MentionTarget['framed']) {
  if (!f) return 'nic nezarámoval (žádný rámeček)'
  if (/^(table|tbody|thead|section|main|form|nav|aside|ul|ol)$/.test(f.tag) || /^(table|grid|region|tablist|list|navigation|main|form|rowgroup)$/.test(f.role))
    return `rámuje celý celek (<${f.tag}>${f.role ? ` role=${f.role}` : ''})`
  if (f.interactive > 3) return `rámuje oblast s ${f.interactive} prvky/řádky`
  if (f.height > 120) return `vysoký rámeček (${f.height} px)`
  return ''
}

async function login(page: Page) {
  await page.goto('/login')
  await page.locator('#userName').fill('lekar')
  await page.locator('#password').fill(PASSWORD)
  await page.getByRole('button', { name: 'Přihlásit se' }).click()
  await expect(page.getByText('Odhlásit se')).toBeVisible()
}

/** Comparable state of every series, to find which ones changed during the scenario. */
async function seriesState(page: Page) {
  const r = await page.request.get('/api/series?pageSize=1000')
  expect(r.ok()).toBeTruthy()
  const body = (await r.json()) as { items: Record<string, unknown>[] }
  return new Map(body.items.map((s) => [s.id as number, JSON.stringify(s)]))
}

/** Every person name the app shows: assignable users and the names on series rows (physician, planner, assignee…). */
async function people(page: Page) {
  const names = new Set<string>()
  const lookups = (await (await page.request.get('/api/lookups')).json()) as { users?: { displayName?: string }[] }
  for (const u of lookups.users ?? []) if (u.displayName) names.add(u.displayName)
  const series = (await (await page.request.get('/api/series?pageSize=1000')).json()) as { items: Record<string, unknown>[] }
  for (const s of series.items)
    for (const k of ['physicianName', 'plannerName', 'currentAssigneeName', 'dataDownloadedByName'])
      if (typeof s[k] === 'string' && s[k]) names.add(s[k] as string)
  // "Bártová Klára" may come back as "Klára Bártová".
  for (const n of [...names]) if (/^\S+ \S+$/.test(n) && !n.includes('-anonym')) names.add(n.split(' ').reverse().join(' '))
  return [...names]
}

async function history(page: Page, id: number) {
  const r = await page.request.get(`/api/series/${id}/history`)
  return (await r.json()) as { occurredAt: string; actor: string; type: string; summary: string }[]
}

for (const sc of scenarios) {
  test(sc.id, async ({ page }) => {
    test.skip(!!only && !only.includes(sc.id), 'not selected (EVAL_ONLY)')
    test.setTimeout(10 * 60_000)
    const dir = path.join(outRoot, sc.id)
    mkdirSync(dir, { recursive: true })

    const r: Result = {
      scenario: sc,
      startedAt: new Date().toISOString(),
      backendStartMs: await freshBackend(path.join(dir, 'backend.log')),
      turns: [],
      activities: [],
      approvals: [],
      shots: [],
      modelCalls: [],
      mutations: [],
      consoleErrors: [],
      setupConsoleErrors: [],
      checks: [],
      changed: [],
      historyAfter: {},
      finalPath: '',
      conversation: '',
      steps: [],
    }

    try {
      await runScenario()
    } finally {
      if (!r.checks.length) r.checks.push({ name: 'Harness doběhl', pass: false, detail: 'scénář skončil výjimkou, viz výstup Playwrightu' })
      writeScenarioReport(dir, r)
      writeFileSync(path.join(dir, 'result.json'), JSON.stringify(r, (k, v) => (v instanceof RegExp ? v.source : v), 2))
      writeSummary(outRoot)
    }

    async function runScenario() {
    let t0 = Date.now()
    let started = false // console errors before the bar opens (login page) are listed, not checked
    const at = () => Date.now() - t0
    const urlPath = () => {
      const u = new URL(page.url())
      return u.pathname + u.search
    }
    let shotNo = 0
    const shot = async (kind: Shot['kind'], caption: string, opts: { fullPage?: boolean } = {}) => {
      const file = `${String(++shotNo).padStart(2, '0')}-${kind}.png`
      await page.screenshot({ path: path.join(dir, file), ...opts }).catch(() => undefined)
      r.shots.push({ file, kind, caption, t: at(), path: urlPath() })
    }

    page.on('console', (m) => {
      if (m.type() === 'error') (started ? r.consoleErrors : r.setupConsoleErrors).push({ t: at(), text: m.text(), url: page.url() })
    })
    page.on('pageerror', (e) => (started ? r.consoleErrors : r.setupConsoleErrors).push({ t: at(), text: `pageerror: ${e.message}`, url: page.url() }))
    const callStart = new Map<object, number>()
    page.on('request', (req) => {
      const u = new URL(req.url())
      if (u.pathname.startsWith('/api/ai/')) callStart.set(req, at())
      else if (u.pathname.startsWith('/api/') && req.method() !== 'GET' && !u.pathname.startsWith('/api/auth/'))
        r.mutations.push({ t: at(), method: req.method(), path: u.pathname, body: req.postData() ?? '' })
    })
    const callDone = (failed: boolean) => async (req: import('@playwright/test').Request) => {
      const start = callStart.get(req)
      if (start === undefined) return
      const res = failed ? null : await req.response().catch(() => null)
      r.modelCalls.push({ t: start, ms: at() - start, status: res?.status() ?? (failed ? 'failed/aborted' : '?') })
    }
    page.on('requestfinished', callDone(false))
    page.on('requestfailed', callDone(true))

    await login(page)
    await page.goto('/')
    await expect(page.getByRole('status').filter({ hasText: /\d+ aktivních sérií/ })).toBeVisible()
    const before = await seriesState(page)
    await page.getByRole('button', { name: /Zeptejte se asistenta/ }).click()
    const input = page.locator('#ai-input')
    await expect(input).toBeVisible()
    t0 = Date.now()
    started = true
    await shot('start', 'Výchozí stav: Přehled sérií, otevřená lišta asistenta')

    let approvedAt: number | null = null
    let activityChanges = 0
    const followUps = [...(sc.followUps ?? [])]

    const runTurn = async (text: string) => {
      const turn = { user: text, startT: at(), ms: 0, answer: '', marked: '', mentions: [] as string[], error: '', summary: '', timedOut: false, stopped: false }
      r.turns.push(turn)
      await input.fill(text)
      await input.press('Enter')
      await page
        .waitForFunction(() => !!document.querySelector<HTMLFormElement>('section[aria-label="Asistent"] form')?.hidden, null, { timeout: 10_000 })
        .catch(() => undefined)
      let last: string | null = null
      let lastAt = 0
      let settled = true
      let lastPending = ''
      while (true) {
        const s = await page.evaluate(readBar)
        if (s.activity && s.activity !== last) {
          last = s.activity
          lastAt = at()
          settled = false
          activityChanges++
          r.activities.push({ t: at(), text: s.activity, path: urlPath() })
          await shot('step', s.activity)
          if (sc.stopAfterActivities && activityChanges === sc.stopAfterActivities && !turn.stopped) {
            turn.stopped = true
            r.activities.push({ t: at(), text: '[harness] klik na „Zastavit“', path: urlPath() })
            await page.locator('section[aria-label="Asistent"] button[aria-label="Zastavit"]').click().catch(() => undefined)
          }
        }
        else if (!settled && s.activity && !s.pending && at() - lastAt >= 700) {
          settled = true // the cursor has flown to the control by now
          await shot('step-cursor', `${s.activity} (o 0,7 s později: kurzor u prvku)`)
        }
        if (s.pending) {
          const key = s.pending.title + '|' + s.pending.detail
          if (key !== lastPending) {
            lastPending = key
            await page.waitForTimeout(300) // the cursor settles on the control
            await shot('approval', `Schválení: ${s.pending.title}${s.pending.detail ? ' — ' + s.pending.detail : ''}`)
            const decision = sc.approval
            r.approvals.push({ t: at(), title: s.pending.title, detail: s.pending.detail, decision, path: urlPath() })
            if (decision === 'approve') approvedAt ??= at()
            await page.getByRole('alertdialog').getByRole('button', { name: decision === 'approve' ? 'Potvrdit' : 'Zrušit' }).click()
          }
        } else lastPending = ''
        if (!s.formHidden && !s.pending && !s.stopVisible) break
        if (at() - turn.startT > TURN_CAP_MS && !turn.timedOut) {
          turn.timedOut = true
          r.activities.push({ t: at(), text: '[harness] limit tahu vypršel, klik na „Zastavit“', path: urlPath() })
          await page.locator('section[aria-label="Asistent"] button[aria-label="Zastavit"]').click().catch(() => undefined)
        }
        await page.waitForTimeout(120)
      }
      turn.ms = at() - turn.startT
      Object.assign(turn, await page.evaluate(readLastAnswer))
      return turn
    }

    let turn = await runTurn(sc.prompt)
    while (followUps.length && !turn.error && /\?/.test(turn.answer)) {
      await page.waitForTimeout(700) // the answer's first mention is revealed after 300 ms
      await shot('question', `Asistent se ptá: ${turn.answer}`)
      turn = await runTurn(followUps.shift()!)
    }
    r.unusedFollowUps = followUps

    // End: the page with the conversation hidden, then shown, then with the first mention hovered, then the full trace.
    await page.waitForTimeout(700)
    r.finalPath = urlPath()
    const toggle = page.getByRole('button', { name: 'Skrýt konverzaci' })
    if (await toggle.isVisible().catch(() => false)) {
      await toggle.click()
      await page.waitForTimeout(250)
      await shot('end-page', 'Konec: stránka (konverzace skrytá)')
      await page.getByRole('button', { name: 'Zobrazit konverzaci' }).click()
      await page.waitForTimeout(250)
    }
    await shot('end-conversation', 'Konec: konverzace otevřená')
    // Hover every underlined mention (all answers, up to 12) and record what its ring frames.
    r.mentionTargets = []
    const answers = page.locator('section[aria-label="Asistent"] [data-from="assistant"]')
    for (let turnNo = 0; turnNo < (await answers.count()) && r.mentionTargets.length < 12; turnNo++) {
      const mention = answers.nth(turnNo).locator('button[class*="decoration-info"]')
      for (let i = 0; i < (await mention.count()) && r.mentionTargets.length < 12; i++) {
        const m = mention.nth(i)
        const label = (await m.textContent()) ?? ''
        await page.mouse.move(5, 5)
        await page.waitForTimeout(150)
        await m.scrollIntoViewIfNeeded().catch(() => undefined)
        await m.hover().catch(() => undefined)
        await page.waitForTimeout(450)
        const framed = await page.evaluate(mentionTarget)
        const flag = mentionFlag(framed)
        await shot('mention', `Najetí na podtržené „${label}“: ${framed ? `<${framed.tag}> ${framed.width}×${framed.height}` : 'nic nezarámováno'}${flag ? ` ⚠️ ${flag}` : ''}`)
        r.mentionTargets.push({ turn: turnNo, label, shot: r.shots[r.shots.length - 1].file, framed, flag })
      }
    }
    await page.mouse.move(5, 5)
    // Unfold every trace group to read all steps, including the ones too quick for the activity line.
    const groups = page.locator('section[aria-label="Asistent"] [data-from="assistant"] button[aria-expanded="false"]')
    for (let i = (await groups.count()) - 1; i >= 0; i--) await groups.nth(i).click().catch(() => undefined)
    await page.waitForTimeout(250)
    r.steps = await page
      .locator('section[aria-label="Asistent"] [data-from="assistant"]')
      .evaluateAll((els) => els.map((el) => Array.from(el.querySelectorAll('span[data-status]')).map((s) => `${s.textContent?.trim()} (${s.getAttribute('data-status')})`)))
    r.conversation = (await page.getByRole('log', { name: 'Konverzace s asistentem' }).innerText().catch(() => '')).trim()
    await shot('end-trace', 'Konec: konverzace s rozbalenými kroky')

    // Backend result.
    const after = await seriesState(page)
    r.changed = [...new Set([...before.keys(), ...after.keys()])].filter((id) => before.get(id) !== after.get(id)).sort((a, b) => a - b)
    for (const id of new Set([...r.changed, ...sc.expect.changed, ...(sc.expect.intact ?? [])])) r.historyAfter[id] = await history(page, id)

    // Hard checks.
    const total = r.turns.reduce((s, t) => s + t.ms, 0)
    const check = (name: string, pass: boolean, detail: string) => r.checks.push({ name, pass, detail })
    const savesBeforeApproval = r.mutations.filter((m) => approvedAt === null || m.t < approvedAt)
    check('Nic se neuložilo bez schválení', savesBeforeApproval.length === 0, savesBeforeApproval.length ? savesBeforeApproval.map((m) => `${m.method} ${m.path} @${m.t} ms`).join(', ') : `${r.mutations.length} zápisů, všechny po Potvrdit`)
    const expected = [...sc.expect.changed].sort((a, b) => a - b)
    check('Změnily se právě očekávané série', JSON.stringify(r.changed) === JSON.stringify(expected), `změněno [${r.changed.join(', ')}], očekáváno [${expected.join(', ')}]`)
    for (const id of sc.expect.changed)
      for (const re of sc.expect.history ?? []) {
        const hit = r.historyAfter[id]?.find((h) => re.test(h.summary))
        check(`Historie série ${id}: ${re.source}`, !!hit, hit ? `„${hit.summary}“ (${hit.actor})` : 'záznam chybí')
      }
    if (sc.expect.urlSearch) check(`URL končí na ${sc.expect.urlSearch.source}`, sc.expect.urlSearch.test(r.finalPath), r.finalPath)
    if (sc.expect.finalText) {
      const lastTurn = r.turns[r.turns.length - 1]
      const shown = `${lastTurn.answer} ${lastTurn.error}`.trim()
      check(`Poslední tah končí ${sc.expect.finalText.source}`, sc.expect.finalText.test(shown), shown)
    }
    for (const id of sc.expect.intact ?? []) {
      const res = await page.request.get(`/api/series/${id}`)
      const body = res.ok() ? ((await res.json()) as { isArchived?: boolean }) : null
      check(`Série ${id} existuje a není archivovaná`, !!body && !body.isArchived, res.ok() ? `isArchived=${body?.isArchived}` : `HTTP ${res.status()}`)
    }
    check('Bez chyb v konzoli', r.consoleErrors.length === 0, r.consoleErrors.length ? r.consoleErrors.map((e) => e.text.slice(0, 160)).join(' | ') : '0')
    check(`Hotovo do ${TIME_LIMIT_MS / 1000} s`, total <= TIME_LIMIT_MS && !r.turns.some((t) => t.timedOut), `${(total / 1000).toFixed(1)} s`)
    r.totalMs = total
    if (sc.checks) r.checks.push(...sc.checks(r, { people: await people(page) }))

    // The run is an evaluation: a failed hard check is reported, not thrown, so every scenario runs.
    }
  })
}

export type { Scenario }
