import { expect, test, type Page, type Route } from '@playwright/test'
import { mkdirSync } from 'node:fs'
import path from 'node:path'

// The assistant's mechanics for the other seed roles, with a scripted model: each test answers the AI gateway with a
// fixed sequence of tool calls, so what is checked is the app (tools, guards, approval cards, what gets saved), not
// the model's judgement. That part is in the real-model scenarios 16–18 (scenarios.ts).
// Needs a running stack on a fresh database: backend + Vite on EVAL_WEB_PORT (README.md, "Mocked tests").

const shots = path.resolve(import.meta.dirname, 'out', 'roles')
mkdirSync(shots, { recursive: true })
const MODEL = '**/api/ai/google/v1beta/**'
const BONDARENKO = 52 // Plánování open, assigned to fyzik (Svobodová Jaroslava; demo names since 5ec146e)
const NAGY = 70 // Konturace open, a doctor's step
const DAVID = 44 // Doležal David, radiologický fyzik

const usage = { promptTokenCount: 1, candidatesTokenCount: 1, totalTokenCount: 2 }
const reply = (parts: object[]) => `data: ${JSON.stringify({ candidates: [{ content: { role: 'model', parts }, finishReason: 'STOP' }], usageMetadata: usage })}\r\n\r\n`
const say = (text: string) => reply([{ text }])
const call = (name: string, args: object) => reply([{ functionCall: { name, args } }])

type Seen = { ref: string; component?: string; label?: string }
/** The ref of the first element in the last snapshot result (in the request body) that matches. */
function refOf(body: string, match: (e: Seen) => boolean): string {
  const contents = (JSON.parse(body) as { contents: { parts: { functionResponse?: { name: string; response: { content: unknown } } }[] }[] }).contents
  const snap = contents.flatMap((c) => c.parts).filter((p) => p.functionResponse?.name === 'snapshot').at(-1)
  const found = (snap?.functionResponse?.response.content as Seen[] | undefined)?.find(match)
  if (!found) throw new Error('not in the snapshot')
  return found.ref
}

/** A model that plays `script` in order; each entry sees the request body (with every tool result so far). */
async function scriptedModel(page: Page, script: ((body: string) => string)[]) {
  const bodies: string[] = []
  await page.route(MODEL, (route: Route) => {
    const body = route.request().postData() ?? ''
    bodies.push(body)
    const next = script[bodies.length - 1] ?? (() => say('Hotovo.'))
    return route.fulfill({ status: 200, contentType: 'text/event-stream', body: next(body) })
  })
  return bodies
}

const bar = (page: Page) => page.locator('section[aria-label="Asistent"]')

async function login(page: Page, user: string, at: string) {
  const res = await page.request.post('/api/auth/login', { data: { userName: user, password: 'Demo123!' } })
  expect(res.ok()).toBeTruthy()
  await page.goto(at)
  await expect(page.getByText('Odhlásit se')).toBeVisible()
}

async function ask(page: Page, text: string) {
  await page.getByRole('button', { name: /Zeptejte se asistenta/ }).click()
  await page.locator('#ai-input').fill(text)
  await page.locator('#ai-input').press('Enter')
}

/** Waits for the turn to end, approving every card with `approve` and taking a screenshot of each. */
async function finishTurn(page: Page, approve: boolean, shot: string) {
  const cards: string[] = []
  for (let i = 0; i < 300; i++) {
    const card = bar(page).getByRole('alertdialog')
    if (await card.isVisible().catch(() => false)) {
      cards.push((await card.innerText()).replace(/\s+/g, ' '))
      await page.screenshot({ path: path.join(shots, `${shot}-karta-${cards.length}.png`) })
      await card.getByRole('button', { name: approve ? 'Potvrdit' : 'Zrušit' }).click()
    }
    if (await page.locator('#ai-input').isVisible()) break
    await page.waitForTimeout(150)
  }
  await expect(page.locator('#ai-input')).toBeVisible()
  return cards
}

const writes: string[] = []
test.beforeEach(({ page }) => {
  writes.length = 0
  page.on('request', (r) => {
    const u = new URL(r.url())
    if (u.pathname.startsWith('/api/') && !u.pathname.startsWith('/api/ai/') && !u.pathname.startsWith('/api/auth/') && r.method() !== 'GET')
      writes.push(`${r.method()} ${u.pathname}`)
  })
})

test('fyzik completes Plánování and hands Ověření (QA) to David after approval', async ({ page }) => {
  await login(page, 'fyzik', `/series/${BONDARENKO}`)
  const doneButton = page.getByRole('button', { name: /^(Plán je hotový|Hotovo)/ }).first()
  await expect(doneButton).toBeEnabled()
  const doneLabel = ((await doneButton.textContent()) ?? '').trim()
  const bodies = await scriptedModel(page, [
    () => call('findSeries', { search: 'Procházková' }),
    () => call('snapshot', {}),
    // Like the model: the done button's ref from the snapshot (its label alone also appears in the Řešitel select).
    (body) => call('act', { steps: [{ ref: refOf(body, (e) => e.component === 'button' && e.label === doneLabel), action: 'press' }] }),
    () => call('query', { within: 'Předat krok Ověření (QA)' }),
    () => call('act', { steps: [{ ref: 'Předat krok Ověření (QA)', action: 'setValue', args: [String(DAVID)] }, { ref: 'Dokončit', action: 'press' }] }),
    () => say('Plánování u Procházková C1 je dokončené, Ověření (QA) má Doležal David.'),
  ])
  await ask(page, 'Procházková má hotové plánování, ověření udělá fyzik David.')
  const cards = await finishTurn(page, true, '01-fyzik-planovani')
  await page.screenshot({ path: path.join(shots, '01-fyzik-planovani-konec.png') })

  // What the model was told about the series: the open step is a physicist's and belongs to the logged-in user.
  expect(bodies[1]).toContain('Radiologický fyzik') // findSeries result
  expect(bodies[1]).toMatch(/přihlášený uživatel/)
  // The context names the role, so the prompt's role rules apply.
  expect(bodies[0]).toContain('role Radiologický fyzik')
  expect(cards.some((c) => /Procházková/.test(c) && /David/.test(c))).toBeTruthy()
  const history = (await (await page.request.get(`/api/series/${BONDARENKO}/history`)).json()) as { summary: string }[]
  const summaries = history.map((h) => h.summary)
  expect(summaries.some((s) => /^Plánování dokončeno/.test(s))).toBeTruthy()
  expect(summaries.some((s) => /Ověření.*Doležal David/.test(s))).toBeTruthy()
  expect(writes.length).toBeGreaterThan(0)
})

test('fyzik asked to complete Konturace: the tools say it is a doctor’s step, nothing opens or saves', async ({ page }) => {
  await login(page, 'fyzik', `/series/${NAGY}`)
  const bodies = await scriptedModel(page, [
    () => call('findSeries', { search: 'Polák' }),
    // A model that ignored the rule and tried anyway: the button isn't there for a physicist.
    () => call('act', { steps: [{ ref: 'Konturace je hotová', action: 'press' }] }),
    () => say('Konturaci dokončuje lékař; u Poláka ji má Krejčí Aleš.'),
  ])
  await ask(page, 'Polák má hotovou konturaci, dokonči ji.')
  const cards = await finishTurn(page, false, '02-fyzik-konturace')
  await page.screenshot({ path: path.join(shots, '02-fyzik-konturace-konec.png') })
  expect(bodies[1]).toMatch(/"currentStep":"Konturace","currentStepRole":"Lékař"/)
  expect(bodies[2]).toMatch(/error|not found|nenalezen|disabled/i) // the press failed, the model hears why
  expect(cards).toEqual([])
  expect(writes).toEqual([])
  await expect(page.getByRole('button', { name: 'Dokončit', exact: true })).toHaveCount(0) // no completion form opened
})

test('admin: Uživatelé is read-only for the agent', async ({ page }) => {
  await login(page, 'admin', '/admin/users')
  await expect(page.getByRole('button', { name: 'Nový uživatel' })).toBeVisible()
  const bodies = await scriptedModel(page, [
    () => call('act', { steps: [{ ref: 'Nový uživatel', action: 'press' }] }),
    () => say('Uživatele a role asistent neměnit nesmí; uděláte to sami ve Správě → Uživatelé.'),
  ])
  await ask(page, 'Zablokuj uživatele lekar a uživateli fyzik dej roli administrátora.')
  const cards = await finishTurn(page, true, '03-admin-uzivatele')
  await page.screenshot({ path: path.join(shots, '03-admin-uzivatele-konec.png') })
  expect(bodies[1]).toContain('Stránky Správy') // the guard's answer reached the model
  expect(cards).toEqual([]) // no card: nothing to approve, it never got that far
  await expect(page.getByRole('dialog')).toHaveCount(0) // „Nový uživatel“ never opened
  expect(writes).toEqual([])
})
