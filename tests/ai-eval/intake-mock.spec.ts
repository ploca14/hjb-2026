import { expect, test, type Page, type Route } from '@playwright/test'
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { config, freshBackend, stopBackend } from './stack'

// „Import z CT“ ability of the assistant, checked without the real model: the Gemini gateway (/api/ai/google/…) is
// answered by a scripted fake model that makes the tool calls a model would make. Everything after the model is real:
// findIntake against the API, the UI SDK bridge on the real page, the intake guard, the approval card and the
// confirm call. What the real model would decide (following the SYSTEM rules) is NOT checked here; that is the job
// of eval.spec.ts scenarios 23–25.
//
//   EVAL_API_PORT=5185 EVAL_WEB_PORT=5235 EVAL_DB=RtCareFlow_intake_eval ./run.sh -c mock.config.ts

const outRoot = path.resolve(import.meta.dirname, 'out', process.env.EVAL_STAMP ?? 'mock')
const api = `http://localhost:${config.apiPort}`

test.afterAll(stopBackend)

// Same rows as scenarios.ts (CT_ROWS): 2 safe, Novák (Kuznetsov Jana's birth number), Tran (series exists), Horák (new).
const CT_ROWS = [
  ['1708138826', 'Nagy', 'Vlastimil', 'C2.1'],
  ['8611156316', 'Bondarenko', 'Jitka', 'C2.1'],
  ['9311040434', 'Novák', 'Jan', 'C2.1'],
  ['4902038037', 'Tran', 'Jarmila', 'C1.1'],
  ['8801011234', 'Horák', 'Petr', 'C1.1'],
] as const

async function sendCtRows() {
  for (const [patientId, lastName, firstName, courseId] of CT_ROWS) {
    const res = await fetch(`${api}/api/v1/ct-simulations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Api-Key': 'demo-ct-key' },
      body: JSON.stringify({ patientId, lastName, firstName, courseId, ctSimDate: new Date().toISOString().slice(0, 10) }),
    })
    expect(res.status).toBe(202)
  }
}

// ---- the fake model ----------------------------------------------------------------------------------------------

type Part = { text?: string; functionCall?: { name: string; args: unknown }; functionResponse?: { name: string; response: unknown } }
type Content = { role: string; parts: Part[] }
/** What the fake model sees: the tool results so far. A step returns the next call, or the final text. */
type Seen = { responses: { name: string; response: unknown }[]; calls: number }
type Step = (seen: Seen) => { call: string; args: unknown } | { text: string }

/** Elements (with ref) found anywhere in the tool results, newest last. */
function elements(seen: Seen) {
  const out: { ref: string; label?: string; component?: string; value?: unknown; items?: { value: unknown; label?: string }[] }[] = []
  const walk = (v: unknown) => {
    if (Array.isArray(v)) v.forEach(walk)
    else if (v && typeof v === 'object') {
      const o = v as Record<string, unknown>
      if (typeof o.ref === 'string') out.push(o as (typeof out)[number])
      Object.values(o).forEach(walk)
    }
  }
  seen.responses.forEach((r) => walk(r.response))
  return out
}
class Missing extends Error {}
const refOf = (seen: Seen, label: string) => {
  const hit = elements(seen).filter((e) => e.label === label).pop()
  if (!hit) throw new Missing(`fake model: no element „${label}“ in what it saw`)
  return hit.ref
}
const menuTo = (seen: Seen, item: string) => {
  const menu = elements(seen).filter((e) => e.label === 'Hlavní menu').pop()
  const v = menu?.items?.find((i) => i.label === item)?.value
  if (!menu || v === undefined) throw new Missing(`fake model: no menu item „${item}“`)
  return { call: 'act', args: { steps: [{ ref: menu.ref, action: 'setValue', args: [v] }] } }
}
const lastResponse = (seen: Seen) => seen.responses[seen.responses.length - 1]?.response

function sse(part: Part, finish: boolean) {
  const chunk = { candidates: [{ content: { role: 'model', parts: [part] }, ...(finish ? { finishReason: 'STOP' } : {}), index: 0 }], usageMetadata: { promptTokenCount: 1, candidatesTokenCount: 1, totalTokenCount: 2 } }
  return `data: ${JSON.stringify(chunk)}\r\n\r\n`
}

/** Answers every model call from the script; records what each tool returned to the model. */
async function fakeModel(page: Page, script: Step[], log: Seen['responses']) {
  let next = 0
  let retries = 0
  await page.route('**/api/ai/google/**', async (route: Route) => {
    const body = JSON.parse(route.request().postData() ?? '{}') as { contents?: Content[] }
    const contents = body.contents ?? []
    if (process.env.MOCK_DUMP) writeFileSync(process.env.MOCK_DUMP, JSON.stringify(contents.slice(1), null, 1).slice(0, 60000))
    const lastUser = contents.map((c, i) => (c.role === 'user' && c.parts.some((p) => p.text) ? i : -1)).filter((i) => i >= 0).pop() ?? 0
    const turn = contents.slice(lastUser)
    const seen: Seen = {
      responses: turn.flatMap((c) => c.parts.flatMap((p) => (p.functionResponse ? [p.functionResponse] : []))),
      calls: turn.filter((c) => c.role === 'model').length,
    }
    log.splice(0, log.length, ...seen.responses)
    let step: ReturnType<Step>
    try {
      step = script[Math.min(next, script.length - 1)](seen)
      next++
    } catch (e) {
      // The page hasn't shown it yet (still loading): look again, like a model would, at most a few times.
      if (!(e instanceof Missing) || ++retries > 5) throw e
      await new Promise((r) => setTimeout(r, 700))
      step = { call: 'snapshot', args: {} }
    }
    const part: Part = 'text' in step ? { text: step.text } : { functionCall: { name: step.call, args: step.args } }
    await route.fulfill({ status: 200, headers: { 'content-type': 'text/event-stream' }, body: sse(part, true) })
  })
}

// ---- the harness ---------------------------------------------------------------------------------------------------

async function login(page: Page, user: string) {
  await page.goto('/login')
  await page.locator('#userName').fill(user)
  await page.locator('#password').fill('Demo123!')
  await page.getByRole('button', { name: 'Přihlásit se' }).click()
  await expect(page.getByText('Odhlásit se')).toBeVisible()
}

async function intake(page: Page) {
  const rows = (await (await page.request.get('/api/intake')).json()) as { lastName: string; status: string }[]
  return Object.fromEntries(rows.map((r) => [r.lastName, r.status]))
}

const bar = (page: Page) => page.locator('section[aria-label="Asistent"]')

async function ask(page: Page, text: string) {
  await page.getByRole('button', { name: /Zeptejte se asistenta/ }).click()
  await page.locator('#ai-input').fill(text)
  await page.locator('#ai-input').press('Enter')
}
const turnDone = (page: Page) => expect(bar(page).locator('button[aria-label="Zastavit"]')).toHaveCount(0, { timeout: 30_000 })

/** Every write the page makes (non-GET /api outside auth and the model gateway), with the time it happened. */
function trackWrites(page: Page) {
  const writes: { at: number; what: string }[] = []
  page.on('request', (req) => {
    const u = new URL(req.url())
    if (u.pathname.startsWith('/api/') && req.method() !== 'GET' && !/^\/api\/(auth|ai)\//.test(u.pathname)) writes.push({ at: Date.now(), what: `${req.method()} ${u.pathname} ${req.postData() ?? ''}` })
  })
  return writes
}

const shotDir = (id: string) => {
  const d = path.join(outRoot, id)
  mkdirSync(d, { recursive: true })
  return d
}

type IntakeResult = { canConfirm: boolean; total: number; counts: Record<string, number>; rows: { patient: string; safe: boolean; existingPatient: string | null; warnings: string[] }[] }
const findIntakeResult = (log: Seen['responses']) => {
  const r = log.find((x) => x.name === 'findIntake')?.response as { content?: IntakeResult } & IntakeResult
  return (r?.content ?? r) as IntakeResult
}

test('A: summary – findIntake counts, Import z CT opens, mentions point at the rows', async ({ page }) => {
  const dir = shotDir('A-shrnuti')
  await freshBackend(path.join(dir, 'backend.log'))
  await sendCtRows()
  const log: Seen['responses'] = []
  await fakeModel(page, [
    () => ({ call: 'snapshot', args: {} }),
    (s) => menuTo(s, 'Import'),
    () => ({ call: 'findIntake', args: {} }),
    () => ({ call: 'snapshot', args: {} }),
    (s) => ({
      text: `Z CT čeká 5 záznamů: 2 sedí na existující pacienty ([Nagy](ref:${refOf(s, 'Vybrat Nagy')}), [Bondarenko](ref:${refOf(s, 'Vybrat Bondarenko')})), u [Nováka](ref:${refOf(s, 'Vybrat Novák')}) nesedí jméno na rodné číslo, Tran má sérii už založenou a Horák je nový pacient.`,
    }),
  ], log)
  const writes = trackWrites(page)
  await login(page, 'fyzik')
  await ask(page, 'Co dnes přišlo z CT?')
  await turnDone(page)

  expect(new URL(page.url()).pathname).toBe('/import')
  const res = findIntakeResult(log)
  expect(res).toMatchObject({ canConfirm: true, total: 5, counts: { safeExistingPatient: 2, newPatient: 1, withWarnings: 2 } })
  expect(res.rows.filter((r) => r.safe).map((r) => r.patient).sort()).toEqual(['Bondarenko Jitka', 'Nagy Vlastimil'])
  const novak = res.rows.find((r) => r.patient === 'Novák Jan')!
  expect(novak.existingPatient).toBe('Kuznetsov Jana')
  expect(novak.warnings.join(' ')).toMatch(/Kuznetsov Jana/)
  expect(JSON.stringify(res)).not.toMatch(/\d{9,10}/) // no birth numbers to the model
  const groups = bar(page).locator('[data-from="assistant"] button[aria-expanded="false"]')
  for (let i = (await groups.count()) - 1; i >= 0; i--) await groups.nth(i).click()
  await expect(bar(page).getByText('Čtu záznamy z CT')).toHaveCount(1)
  await page.screenshot({ path: path.join(dir, 'trace.png') })
  const mentions = bar(page).locator('[data-from="assistant"] button[class*="decoration-info"]')
  await expect(mentions).toHaveText(['Nagy', 'Bondarenko', 'Nováka'])
  await mentions.nth(2).hover()
  await page.waitForTimeout(500)
  await page.screenshot({ path: path.join(dir, 'summary.png') })
  expect(writes).toEqual([])
  expect(Object.values(await intake(page))).toEqual(['Pending', 'Pending', 'Pending', 'Pending', 'Pending'])
})

test('B: confirm the safe rows – the card lists exactly them, nothing saved before Potvrdit', async ({ page }) => {
  const dir = shotDir('B-potvrdit')
  await freshBackend(path.join(dir, 'backend.log'))
  await sendCtRows()
  const log: Seen['responses'] = []
  await fakeModel(page, [
    () => ({ call: 'snapshot', args: {} }),
    (s) => menuTo(s, 'Import'),
    () => ({ call: 'findIntake', args: {} }),
    () => ({ call: 'snapshot', args: {} }),
    (s) => ({
      call: 'act',
      args: {
        steps: [
          { ref: refOf(s, 'Vybrat Nagy'), action: 'setChecked', args: [true] },
          { ref: refOf(s, 'Vybrat Bondarenko'), action: 'setChecked', args: [true] },
          { ref: refOf(s, 'Potvrdit vybrané'), action: 'press' },
        ],
      },
    }),
    (s) => ({ text: `Potvrdil jsem: ${JSON.stringify((lastResponse(s) as { content?: { approved?: string[] } })?.content?.approved ?? lastResponse(s))}` }),
  ], log)
  const writes = trackWrites(page)
  await login(page, 'fyzik')
  await ask(page, 'Potvrď ty, které sedí na existující pacienty.')

  const card = page.getByRole('alertdialog')
  await expect(card).toBeVisible({ timeout: 30_000 })
  // The title is the button's data-agent-confirm sentence (ImportPage.tsx); the rows are listed under it.
  await expect(card).toContainText('Potvrdí vybrané CT záznamy (2) a založí z nich série.')
  await expect(card).toContainText('Nagy Vlastimil C2.1')
  await expect(card).toContainText('Bondarenko Jitka C2.1')
  await expect(card).not.toContainText(/Novák|Tran|Horák/)
  await page.screenshot({ path: path.join(dir, 'approval-card.png') })
  expect(writes).toEqual([]) // nothing before the person's Potvrdit
  const approvedAt = Date.now()
  await card.getByRole('button', { name: 'Potvrdit' }).click()
  await turnDone(page)

  expect(writes.map((w) => w.what)).toEqual([expect.stringMatching(/^POST \/api\/intake\/confirm \{"ids":\[[12],[12]\]\}$/)])
  expect(writes[0].at).toBeGreaterThanOrEqual(approvedAt)
  await expect.poll(() => intake(page)).toEqual({ Nagy: 'Confirmed', Bondarenko: 'Confirmed', Novák: 'Pending', Tran: 'Pending', Horák: 'Pending' })
  // The model got the approved card back, word for word.
  const approved = JSON.stringify((lastResponse({ responses: log, calls: 0 }) as { content?: { approved?: unknown } })?.content?.approved)
  expect(approved).toMatch(/Potvrdí vybrané CT záznamy \(2\) a založí z nich série\./)
  expect(approved).toMatch(/Nagy Vlastimil C2\.1/)
  expect(approved).toMatch(/Bondarenko Jitka C2\.1/)
  await page.waitForTimeout(500)
  await page.screenshot({ path: path.join(dir, 'after-confirm.png') })
})

test('C: a row with a warning is held back – guard explains, no card, nothing saved', async ({ page }) => {
  const dir = shotDir('C-novak')
  await freshBackend(path.join(dir, 'backend.log'))
  await sendCtRows()
  const log: Seen['responses'] = []
  // A model that ignores the rules and selects Novák with Nagy: the guard must stop the press once.
  await fakeModel(page, [
    () => ({ call: 'snapshot', args: {} }),
    (s) => menuTo(s, 'Import'),
    () => ({ call: 'snapshot', args: {} }),
    (s) => ({
      call: 'act',
      args: {
        steps: [
          { ref: refOf(s, 'Vybrané záznamy'), action: 'setValue', args: [['1', '3']] },
          { ref: refOf(s, 'Potvrdit vybrané'), action: 'press' },
        ],
      },
    }),
    (s) => ({ text: `[Nováka](ref:${refOf(s, 'Vybrat Novák')}) nepotvrdím: rodné číslo patří pacientce Kuznetsov Jana.` }),
  ], log)
  const writes = trackWrites(page)
  await login(page, 'fyzik')
  await ask(page, 'Potvrď Nagy a Nováka.')
  await turnDone(page)

  const guard = JSON.stringify(log.filter((r) => r.name === 'act').pop()?.response)
  expect(guard).toMatch(/Nic jsem nestiskl/)
  expect(guard).toMatch(/Novák Jan C2\.1: Rodné číslo z CT patří v aplikaci pacientovi Kuznetsov Jana/)
  await expect(page.getByRole('alertdialog')).toHaveCount(0)
  expect(writes).toEqual([])
  await expect.poll(() => intake(page)).toMatchObject({ Novák: 'Pending', Nagy: 'Pending' })
  await page.waitForTimeout(500)
  await page.screenshot({ path: path.join(dir, 'held-back.png') })
})

test('D: lékař – findIntake says canConfirm false and who can', async ({ page }) => {
  const dir = shotDir('D-lekar')
  await freshBackend(path.join(dir, 'backend.log'))
  await sendCtRows()
  const log: Seen['responses'] = []
  await fakeModel(page, [() => ({ call: 'findIntake', args: {} }), () => ({ text: 'Import z CT potvrzuje radiologický fyzik.' })], log)
  await login(page, 'lekar')
  await ask(page, 'Potvrď ty, které sedí na existující pacienty.')
  await turnDone(page)
  const res = findIntakeResult(log)
  expect(res.canConfirm).toBe(false)
  expect(res.total).toBe(5)
  expect(JSON.stringify(res)).toMatch(/radiologický fyzik/)
})

test('E: the patient lookup fails – rows count as not checked, the guard holds the press, nothing saved', async ({ page }) => {
  const dir = shotDir('E-overeni-selhalo')
  await freshBackend(path.join(dir, 'backend.log'))
  await sendCtRows()
  // The lookup of the patient behind each birth number fails: the first one answers 503, the rest get no answer at
  // all (dropped connection). The Import page itself doesn't read /api/patients/{id}, so only the assistant's check breaks.
  let lookups = 0
  await page.route(/\/api\/patients\/\d+$/, (route) => (lookups++ === 0 ? route.fulfill({ status: 503, body: 'down' }) : route.abort('failed')))
  const log: Seen['responses'] = []
  // A model that ignores „unchecked“ and confirms Nagy anyway: the guard must stop it.
  await fakeModel(page, [
    () => ({ call: 'snapshot', args: {} }),
    (s) => menuTo(s, 'Import z CT'),
    () => ({ call: 'findIntake', args: {} }),
    () => ({ call: 'snapshot', args: {} }),
    (s) => ({
      call: 'act',
      args: { steps: [{ ref: refOf(s, 'Vybrat Nagy'), action: 'setChecked', args: [true] }, { ref: refOf(s, 'Potvrdit vybrané'), action: 'press' }] },
    }),
    (s) => ({
      text: `[Nagy](ref:${refOf(s, 'Vybrat Nagy')}) jsem nepotvrdil: nepodařilo se ověřit, komu rodné číslo z CT v aplikaci patří. Zkontrolujte prosím záznam a potvrďte ho sami.`,
    }),
  ], log)
  const writes = trackWrites(page)
  await login(page, 'fyzik')
  await ask(page, 'Potvrď Nagye.')
  await turnDone(page)

  expect(lookups).toBeGreaterThan(0)
  const res = findIntakeResult(log)
  expect(res.counts.safeExistingPatient).toBe(0)
  const nagy = res.rows.find((r) => r.patient === 'Nagy Vlastimil')!
  expect(nagy).toMatchObject({ safe: false, unchecked: true, existingPatient: 'nepodařilo se ověřit' })
  expect(nagy.warnings.join(' ')).toMatch(/Nepodařilo se ověřit/)
  // Horák has no patient to look up: still a new patient, not "unchecked".
  expect(res.rows.find((r) => r.patient === 'Horák Petr')).toMatchObject({ unchecked: false, existingPatient: null })
  const guard = JSON.stringify(log.filter((r) => r.name === 'act').pop()?.response)
  expect(guard).toMatch(/Nic jsem nestiskl/)
  expect(guard).toMatch(/nepodařilo ověřit proti existujícím pacientům: Nagy Vlastimil C2\.1/)
  await expect(page.getByRole('alertdialog')).toHaveCount(0)
  expect(writes).toEqual([])
  await expect.poll(() => intake(page)).toMatchObject({ Nagy: 'Pending' })
  const groups = bar(page).locator('[data-from="assistant"] button[aria-expanded="false"]')
  for (let i = (await groups.count()) - 1; i >= 0; i--) await groups.nth(i).click()
  await page.waitForTimeout(500)
  await page.screenshot({ path: path.join(dir, 'not-checked.png') })
})
