// "The agent can't save without the person" as a structural guarantee: the write gate in the core API client
// (web/src/app/writeGate.ts) with the AI policy (web/src/features/ai/write-gate.ts). Deterministic, mocked model
// (no Gemini calls), like takeover.spec.ts:
//
//   EVAL_WEB_PORT=5211 npx playwright test -c write-gate.config.ts      # against a running stack
//
// Every test changes who owns Konturace of series 70 (Nagy); any database with that step open works.
import { expect, test, type APIRequestContext, type Page, type Route } from '@playwright/test'
import { mkdirSync } from 'node:fs'
import path from 'node:path'

const BLOCKED = 'Uložení bylo zablokováno: chybí schválení člověka.'
const TAKEN_OVER = 'Převzali jste řízení, asistent se zastavil.'
const out = path.resolve(import.meta.dirname, 'out', 'write-gate')
mkdirSync(out, { recursive: true })

type Part = { text: string } | { functionCall: { name: string; args: unknown } }
type Reply = { parts: Part[]; delayMs?: number }
const act = (...steps: { ref: string; action: string; args?: unknown[] }[]): Part => ({ functionCall: { name: 'act', args: { steps } } })
const say = (text: string): Part => ({ text })

function sse(parts: Part[]) {
  const chunk = {
    candidates: [{ content: { role: 'model', parts }, finishReason: 'STOP', index: 0 }],
    usageMetadata: { promptTokenCount: 1, candidatesTokenCount: 1, totalTokenCount: 2 },
    modelVersion: 'mock',
  }
  return `data: ${JSON.stringify(chunk)}\r\n\r\n`
}

/** Scripted model: the n-th call gets replies[n]; returns every request body. */
async function mockModel(page: Page, replies: Reply[]) {
  const calls: string[] = []
  await page.route('**/api/ai/google/**', async (route) => {
    calls.push(route.request().postData() ?? '')
    const reply = replies[calls.length - 1] ?? { parts: [say('(mock: no more replies)')] }
    if (reply.delayMs) await new Promise((r) => setTimeout(r, reply.delayMs))
    await route.fulfill({ status: 200, contentType: 'text/event-stream', body: sse(reply.parts) }).catch(() => undefined)
  })
  return calls
}

/** Every core write that actually left the browser (the gate answers blocked ones itself, so they never show here). */
function recordWrites(page: Page) {
  const writes: string[] = []
  page.on('request', (req) => {
    const u = new URL(req.url())
    if (u.pathname.startsWith('/api/') && !/^\/api\/(ai|auth)\//.test(u.pathname) && req.method() !== 'GET') writes.push(`${req.method()} ${u.pathname}`)
  })
  return writes
}

const consoleErrors: string[] = []
const bar = (page: Page) => page.locator('section[aria-label="Asistent"]')
const card = (page: Page) => page.getByRole('alertdialog', { name: 'Potvrďte změnu' })

async function login(page: Page, url: string) {
  page.on('console', (m) => {
    if (m.type() === 'error') consoleErrors.push(m.text())
  })
  await page.goto('/login')
  await page.locator('#userName').fill('lekar')
  await page.locator('#password').fill('Demo123!')
  await page.getByRole('button', { name: 'Přihlásit se' }).click()
  await expect(page.getByText('Odhlásit se')).toBeVisible()
  await page.goto(url)
  consoleErrors.length = 0 // the login page's 401 on /api/auth/me isn't ours
}

async function openBar(page: Page) {
  await page.getByRole('button', { name: /Zeptejte se asistenta/ }).click()
  await expect(page.locator('#ai-input')).toBeVisible()
}

async function send(page: Page, text: string) {
  await page.locator('#ai-input').fill(text)
  await page.locator('#ai-input').press('Enter')
}

type Step = { id: number; displayName: string; assigneeUserId?: number | null; assigneeName?: string | null }
async function konturace(page: Page): Promise<Step> {
  const res = await page.request.get('/api/series/70')
  const s = (await res.json()) as { steps: Step[] }
  return s.steps.find((st) => st.displayName === 'Konturace')!
}

/** A physician other than the current owner of Konturace (the step's role), from /api/lookups. */
async function otherPerson(page: Page) {
  const current = await konturace(page)
  const { users } = (await (await page.request.get('/api/lookups')).json()) as { users: { id: number; displayName: string; roleName: string }[] }
  const pick = users.find((u) => u.roleName === 'Physician' && u.id !== current.assigneeUserId)!
  return { value: String(pick.id), label: pick.displayName }
}

/** The bridge's ref of the assignee picker whose label starts with `prefix` („Řešitel kroku Konturace: K-anonym Aleš“). */
async function pickerRef(page: Page, prefix: string) {
  await expect.poll(() => page.evaluate((p) => {
    const agent = (window as unknown as { __uiAgent: { snapshot: () => { ref: string; label?: string }[] } }).__uiAgent
    return agent.snapshot().find((e) => e.label?.startsWith(p))?.ref ?? ''
  }, prefix)).not.toBe('')
  return page.evaluate((p) => {
    const agent = (window as unknown as { __uiAgent: { snapshot: () => { ref: string; label?: string }[] } }).__uiAgent
    return agent.snapshot().find((e) => e.label?.startsWith(p))!.ref
  }, prefix)
}

/** Serves NowCard as if a developer forgot the mark and named the assignee picker differently. */
async function unmarkAssigneePicker(page: Page) {
  await page.route('**/src/features/detail/NowCard.tsx*', async (route: Route) => {
    const res = await route.fetch()
    const body = (await res.text()).replaceAll('Řešitel kroku ', 'Vybrat osobu ').replaceAll('"data-agent-confirm":', '"data-was-marked":')
    await route.fulfill({ response: res, body })
  })
}

/** The person picks someone in the assignee picker with the mouse. */
async function personPicks(page: Page, label: string, person: string) {
  const trigger = page.getByRole('button', { name: new RegExp(`^${label}`) })
  const option = page.getByRole('option', { name: person })
  await trigger.click()
  // A takeover ends the turn and the bar takes focus back, which closes the popup; the person just opens it again.
  if (!(await option.isVisible({ timeout: 1500 }).catch(() => false))) {
    await page.waitForTimeout(500)
    if (!(await option.isVisible())) await trigger.click()
  }
  await option.click()
}

test.beforeEach(() => {
  consoleErrors.length = 0
})

// Leave Konturace with the owner it had (lekar's own step), so takeover.spec.ts and the evals find it as they expect.
// `request` has its own cookies, so signing in here doesn't touch the page's session.
let owner: { stepId: number; userId: number | null } | null = null
async function konturaceVia(request: APIRequestContext): Promise<Step> {
  await request.post('/api/auth/login', { data: { userName: 'lekar', password: 'Demo123!' } })
  const s = (await (await request.get('/api/series/70')).json()) as { steps: Step[] }
  return s.steps.find((st) => st.displayName === 'Konturace')!
}
test.beforeEach(async ({ request }) => {
  if (owner) return
  const st = await konturaceVia(request)
  owner = { stepId: st.id, userId: st.assigneeUserId ?? null }
})
test.afterEach(async ({ request }) => {
  if (!owner || (await konturaceVia(request)).assigneeUserId === owner.userId) return
  const res = await request.post(`/api/steps/${owner.stepId}/assign`, { data: { assigneeUserId: owner.userId, reason: null } })
  expect(res.ok(), 'restore the owner').toBe(true)
})

test('1 · schválený krok → odejde právě jeden zápis a uloží se', async ({ page }) => {
  await login(page, '/series/70')
  await openBar(page)
  const writes = recordWrites(page)
  const who = await otherPerson(page)
  const calls = await mockModel(page, [
    { parts: [act({ ref: await pickerRef(page, 'Řešitel kroku Konturace'), action: 'setValue', args: [who.value] })] },
    { parts: [say(`Konturaci teď má ${who.label}.`)] },
  ])
  await send(page, `Předej konturaci u Nagye: ${who.label}.`)
  await expect(card(page)).toBeVisible()
  expect(writes, 'nothing before „Potvrdit“').toEqual([])
  await card(page).getByRole('button', { name: 'Potvrdit' }).click()
  await expect(bar(page).getByText(`Konturaci teď má ${who.label}.`)).toBeVisible()
  await expect.poll(async () => (await konturace(page)).assigneeName).toBe(who.label)
  await page.screenshot({ path: path.join(out, '1-approved-saved.png') })
  console.log(`writes: ${writes.join(', ')}`)
  expect(writes).toHaveLength(1)
  expect(writes[0]).toMatch(/^POST \/api\/steps\/\d+\/assign$/)
  expect(calls[1]).not.toContain(BLOCKED)
  await expect(bar(page).getByText(BLOCKED)).toHaveCount(0)
  expect(consoleErrors).toEqual([])
})

test('2 · odmítnutá karta → žádný zápis neodejde', async ({ page }) => {
  await login(page, '/series/70')
  await openBar(page)
  const writes = recordWrites(page)
  const before = await konturace(page)
  const who = await otherPerson(page)
  await mockModel(page, [{ parts: [act({ ref: await pickerRef(page, 'Řešitel kroku Konturace'), action: 'setValue', args: [who.value] })] }, { parts: [say('(nemělo by být vidět)')] }])
  await send(page, `Předej konturaci u Nagye: ${who.label}.`)
  await expect(card(page)).toBeVisible()
  await card(page).getByRole('button', { name: 'Zrušit' }).click()
  await expect(bar(page).getByText(/nic se neuložilo/)).toBeVisible()
  await page.waitForTimeout(1500)
  expect(writes).toEqual([])
  expect((await konturace(page)).assigneeUserId).toBe(before.assigneeUserId)
  expect(consoleErrors).toEqual([])
})

test('3 · neoznačený a přejmenovaný ukládací prvek bez schválení → zápis zablokován, asistent i člověk to vědí', async ({ page }) => {
  await unmarkAssigneePicker(page)
  await login(page, '/series/70')
  await openBar(page)
  const writes = recordWrites(page)
  const before = await konturace(page)
  await expect(page.getByRole('button', { name: /^Vybrat osobu Konturace/ })).toBeVisible()
  expect(await page.locator('[data-agent-confirm*="řešitele kroku Konturace"]').count(), 'the mark is gone').toBe(0)
  const who = await otherPerson(page)
  const calls = await mockModel(page, [
    { parts: [act({ ref: await pickerRef(page, 'Vybrat osobu Konturace'), action: 'setValue', args: [who.value] })] },
    { parts: [say('Uložení se nepovedlo: chybí vaše schválení, nic se nezměnilo.')] },
  ])
  await send(page, `Předej konturaci u Nagye: ${who.label}.`)
  await expect(bar(page).getByText(BLOCKED)).toBeVisible()
  await expect(bar(page).getByText('Uložení se nepovedlo: chybí vaše schválení, nic se nezměnilo.')).toBeVisible()
  await page.waitForTimeout(1000)
  await page.screenshot({ path: path.join(out, '3-blocked.png') })
  // A warning, not a muted note: the warn notice, and the step that set the save off failed in the trace.
  await expect(bar(page).locator('[data-blocked-save]')).toHaveClass(/bg-warn-bg/)
  await bar(page).getByRole('button', { name: /^1 krok/ }).click()
  await expect(bar(page).locator('[data-status="error"]')).toHaveCount(1)
  await bar(page).screenshot({ path: path.join(out, '3-blocked-detail.png') })
  await expect(card(page), 'no card was ever needed for the gate to hold').toHaveCount(0)
  expect(writes, 'the write never left the browser').toEqual([])
  expect((await konturace(page)).assigneeUserId).toBe(before.assigneeUserId)
  expect(calls).toHaveLength(2)
  expect(calls[1], 'the agent was told').toContain(BLOCKED)
  console.log(`tool result: ${/Uložení bylo zablokováno[^"\\]*/.exec(calls[1])?.[0]}`)
  expect(consoleErrors).toEqual([])
})

test('4a · člověk sám uloží uprostřed tahu agenta → zápis projde', async ({ page }) => {
  await login(page, '/series/70')
  await openBar(page)
  const writes = recordWrites(page)
  const who = await otherPerson(page)
  const calls = await mockModel(page, [{ parts: [say('(přemýšlím)')], delayMs: 20_000 }])
  await send(page, 'Kdo má konturaci u Nagye?')
  await expect.poll(() => calls.length).toBe(1) // the agent's turn is running, its model call is pending
  // The first press takes over (the turn ends); the bar then closes on the person's next click outside it (1f99144),
  // so the takeover note is checked before the pick, not after.
  await page.getByRole('button', { name: /^Řešitel kroku Konturace/ }).click()
  await expect(bar(page).getByText(TAKEN_OVER)).toBeVisible()
  await personPicks(page, 'Řešitel kroku Konturace', who.label)
  await expect.poll(async () => (await konturace(page)).assigneeName).toBe(who.label)
  expect(writes).toHaveLength(1)
  await expect(bar(page).getByText(BLOCKED)).toHaveCount(0)
  expect(consoleErrors).toEqual([])
})

test('4b · v režimu průvodce ukládá člověk sám → zápis projde', async ({ page }) => {
  await login(page, '/series/70')
  await openBar(page)
  const writes = recordWrites(page)
  const who = await otherPerson(page)
  const calls = await mockModel(page, [{ parts: [say('Klikněte na pole Řešitel kroku Konturace a vyberte kolegu.')], delayMs: 20_000 }])
  await send(page, 'Ukaž mi, jak předám konturaci kolegovi.')
  await expect.poll(() => calls.length).toBe(1) // the guided turn is running, its model call is pending
  await personPicks(page, 'Řešitel kroku Konturace', who.label)
  await expect.poll(async () => (await konturace(page)).assigneeName).toBe(who.label)
  expect(writes).toHaveLength(1)
  await expect(bar(page).getByText(TAKEN_OVER), 'a guide is not a takeover').toHaveCount(0)
  await expect(bar(page).getByText(BLOCKED)).toHaveCount(0)
  expect(consoleErrors).toEqual([])
})

test('5 · bez AI (jen jádro) se ukládá jako dřív', async ({ page }) => {
  // The shell loads AI only through ai-mount's lazy import; serve an empty module instead, as if features/ai were deleted.
  await page.route('**/src/features/ai/AiAssistant.tsx*', (route) =>
    route.fulfill({ contentType: 'text/javascript', body: 'export default function AiAssistant() { return null }' }),
  )
  await login(page, '/series/70')
  await expect(page.getByRole('button', { name: /Zeptejte se asistenta/ })).toHaveCount(0)
  const writes = recordWrites(page)
  const current = await konturace(page)
  const who = await otherPerson(page)
  expect(who.label).not.toBe(current.assigneeName)
  await personPicks(page, 'Řešitel kroku Konturace', who.label)
  await expect.poll(async () => (await konturace(page)).assigneeName).toBe(who.label)
  expect(writes).toHaveLength(1)
  expect(consoleErrors).toEqual([])
})
