import { expect, test, type Page, type Route } from '@playwright/test'
import { mkdirSync } from 'node:fs'
import path from 'node:path'

// The assistant bar when the model or the network fails, and „Nová konverzace“. No real model is called: every
// request to the AI gateway (/api/ai/google/…) is answered here (route interception), so no key and no credits are
// needed. Runs against a running stack: backend + Vite on EVAL_WEB_PORT (README.md, "Robustness tests").

const shots = path.resolve(import.meta.dirname, 'out', 'robustness')
mkdirSync(shots, { recursive: true })
const MODEL = '**/api/ai/google/v1beta/**'

const bar = (page: Page) => page.locator('section[aria-label="Asistent"]')
const input = (page: Page) => page.locator('#ai-input')

/** One Gemini SSE chunk per part; the AI SDK reads `data: …` lines. */
function sse(...chunks: object[]) {
  return chunks.map((c) => `data: ${JSON.stringify(c)}\r\n\r\n`).join('')
}
const textReply = (text: string) =>
  sse({ candidates: [{ content: { role: 'model', parts: [{ text }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 1, candidatesTokenCount: 1, totalTokenCount: 2 } })
const callTool = (name: string, args: object) =>
  sse({ candidates: [{ content: { role: 'model', parts: [{ functionCall: { name, args } }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 1, candidatesTokenCount: 1, totalTokenCount: 2 } })
const ok = (route: Route, body: string) => route.fulfill({ status: 200, contentType: 'text/event-stream', body })
const fail = (route: Route, status: number) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify({ error: { code: status, message: `mocked ${status}`, status: 'MOCKED' } }) })

async function openBar(page: Page) {
  const login = await page.request.post('/api/auth/login', { data: { userName: 'lekar', password: 'Demo123!' } })
  expect(login.ok()).toBeTruthy()
  await page.goto('/')
  await expect(page.getByText('Odhlásit se')).toBeVisible()
  await page.getByRole('button', { name: /Zeptejte se asistenta/ }).click()
  await expect(input(page)).toBeVisible()
}

async function send(page: Page, text: string) {
  await input(page).fill(text)
  await input(page).press('Enter')
}

/** The bar is usable again: the field is back, nothing waits for approval. */
async function expectUsable(page: Page) {
  await expect(input(page)).toBeVisible()
  await expect(bar(page).getByRole('alertdialog')).toHaveCount(0)
  await expect(bar(page).getByRole('button', { name: 'Zastavit' })).toHaveCount(0)
}

const errors: string[] = []
test.beforeEach(({ page }) => {
  errors.length = 0
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    // The mocked failures themselves show up as failed requests in the console; anything else is a bug.
    if (m.type() === 'error' && !/Failed to load resource|net::ERR_FAILED/.test(m.text())) errors.push(m.text())
  })
})
test.afterEach(() => expect(errors).toEqual([]))

test('402 out of credit: clear message, retry, bar stays usable', async ({ page }) => {
  let calls = 0
  await page.route(MODEL, (route) => {
    calls++
    return calls === 1 ? fail(route, 402) : fail(route, 503)
  })
  await openBar(page)
  await send(page, 'Co dnes hoří?')
  const alert = bar(page).getByRole('alert')
  await expect(alert).toContainText('Došel kredit')
  await expect(bar(page)).toContainText('nedostupný') // the header no longer says „hotovo, čeká na vás“
  await expectUsable(page)
  expect(calls).toBe(1) // 402 is not retried by the SDK
  await page.screenshot({ path: path.join(shots, '01-402-kredit.png') })

  // „Zkusit znovu“ sends the same question again; this time the service is down (503, retried by the SDK).
  await bar(page).getByRole('button', { name: 'Zkusit znovu' }).click()
  await expect(bar(page).getByRole('alert')).toContainText('není dostupný', { timeout: 30_000 })
  await expect(bar(page).locator('[data-from="user"]')).toHaveCount(1) // the failed exchange was replaced, not repeated
  await expectUsable(page)
  expect(calls).toBeGreaterThan(1)
  await page.screenshot({ path: path.join(shots, '02-retry-503.png') })
})

test('429 quota exhausted (free tier daily limit): its own message, not retried forever', async ({ page }) => {
  await page.route(MODEL, (route) =>
    route.fulfill({
      status: 429,
      contentType: 'application/json',
      body: JSON.stringify({ error: { code: 429, message: 'You exceeded your current quota, please check your plan and billing details.', status: 'RESOURCE_EXHAUSTED' } }),
    }),
  )
  await openBar(page)
  await send(page, 'Co dnes hoří?')
  await expect(bar(page).getByRole('alert')).toContainText('Vyčerpaný limit AI', { timeout: 30_000 })
  await expectUsable(page)
  await page.screenshot({ path: path.join(shots, '03a-429-kvota.png') })
})

test('429 too many requests: „přetížený“', async ({ page }) => {
  await page.route(MODEL, (route) => fail(route, 429))
  await openBar(page)
  await send(page, 'Které série čekají na plánování?')
  await expect(bar(page).getByRole('alert')).toContainText('přetížený', { timeout: 30_000 })
  await expectUsable(page)
  await page.screenshot({ path: path.join(shots, '03-429-pretizeny.png') })
})

test('dropped connection mid-turn: steps so far stay, nothing waits for approval', async ({ page }) => {
  let calls = 0
  await page.route(MODEL, (route) => {
    calls++
    // First call: the model looks at the page (a real tool run in the browser). Then the connection drops.
    return calls === 1 ? ok(route, callTool('snapshot', {})) : route.abort('connectionreset')
  })
  await openBar(page)
  await send(page, 'Kdo má teď Pham?')
  await expect(bar(page).getByRole('alert')).toContainText('není dostupný', { timeout: 30_000 })
  await expectUsable(page)
  await expect(bar(page).getByRole('button', { name: 'Zkusit znovu' })).toBeVisible()
  await page.screenshot({ path: path.join(shots, '04-spojeni-spadlo.png') })
})

test('„Nová konverzace“ clears the log and the model history', async ({ page }) => {
  const bodies: string[] = []
  await page.route(MODEL, (route) => {
    bodies.push(route.request().postData() ?? '')
    return ok(route, textReply(bodies.length === 1 ? 'Dnes hoří 3 série.' : 'Na plánování čeká 43 sérií.'))
  })
  await openBar(page)
  await send(page, 'Co dnes hoří?')
  await expect(bar(page).locator('[data-from="assistant"]')).toContainText('Dnes hoří 3 série.')
  await page.screenshot({ path: path.join(shots, '05-pred-novou-konverzaci.png') })

  await bar(page).getByRole('button', { name: 'Nová konverzace' }).click()
  await expect(bar(page).locator('[data-from]')).toHaveCount(0)
  await expect(bar(page).getByRole('button', { name: 'Co dnes hoří?' })).toBeVisible() // suggestions are back
  await expect(input(page)).toBeFocused()
  await page.screenshot({ path: path.join(shots, '06-nova-konverzace.png') })

  await send(page, 'Které série čekají na plánování?')
  await expect(bar(page).locator('[data-from="assistant"]')).toContainText('Na plánování čeká 43 sérií.')
  // The second request carries only the new question, not the old conversation.
  expect(bodies[1]).toContain('čekají na plánování')
  expect(bodies[1]).not.toContain('Co dnes hoří')
  expect(bodies[1]).not.toContain('Dnes hoří 3 série')
})

test('„Nová konverzace“ cancels a running turn', async ({ page }) => {
  let release!: () => void
  const held = new Promise<void>((r) => (release = r))
  await page.route(MODEL, async (route) => {
    await held // the model "thinks" until the test is done
    await ok(route, textReply('Pozdní odpověď, která se nesmí ukázat.')).catch(() => undefined)
  })
  await openBar(page)
  await send(page, 'Co dnes hoří?')
  await expect(bar(page).getByRole('button', { name: 'Zastavit' })).toBeVisible()
  await page.screenshot({ path: path.join(shots, '07-bezi-tah.png') })
  await bar(page).getByRole('button', { name: 'Nová konverzace' }).click()
  await expectUsable(page)
  await expect(bar(page).locator('[data-from]')).toHaveCount(0)
  release()
  await page.waitForTimeout(500)
  await expect(bar(page)).not.toContainText('Pozdní odpověď')
  await page.screenshot({ path: path.join(shots, '08-zruseny-tah.png') })
})

test('dictation: Live relay fails → records, then the transcription call is out of credit', async ({ page }) => {
  // Dictation tries the browser's Speech API first (#53); without it the Live relay, then the recording fallback this test is about.
  await page.addInitScript(() => {
    delete (window as unknown as Record<string, unknown>).SpeechRecognition
    delete (window as unknown as Record<string, unknown>).webkitSpeechRecognition
  })
  await page.routeWebSocket('**/api/ai/google/live', (ws) => ws.close())
  await page.route(MODEL, (route) => fail(route, 402))
  await openBar(page)
  await bar(page).getByRole('button', { name: 'Diktovat' }).click()
  await expect(bar(page)).toContainText('Nahrávám, přepíšu po zastavení…') // the designed fallback
  await page.screenshot({ path: path.join(shots, '09-diktovani-zalozni-nahravani.png') })
  await page.waitForTimeout(2000) // some fake-mic audio must be recorded, or there is nothing to transcribe
  await bar(page).getByRole('button', { name: 'Zastavit diktování' }).click()
  await expect(bar(page).getByRole('alert')).toContainText('došel kredit')
  await expectUsable(page)
  await page.screenshot({ path: path.join(shots, '10-diktovani-kredit.png') })
})
