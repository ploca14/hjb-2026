// "The user always wins": deterministic checks with a mocked model (no Gemini calls). The model's replies are
// scripted per test through route interception of /api/ai/google/**, with delays, so the person can act exactly
// while a model call or a step is running.
//
//   EVAL_WEB_PORT=5207 npx playwright test -c takeover.config.ts      # against a running stack (fresh-ish database)
//
// Case 3 completes Konturace of series 70 (Nagy); run it on a database where that step is still open.
import { expect, test, type Page, type Request } from '@playwright/test'
import { mkdirSync } from 'node:fs'
import path from 'node:path'

const DAVID = 44 // D-anonym David, radiologický fyzik
const TAKEN_OVER = 'Převzali jste řízení, asistent se zastavil.'
const out = path.resolve(import.meta.dirname, 'out', 'takeover')
mkdirSync(out, { recursive: true })

type Part = { text: string } | { functionCall: { name: string; args: unknown } }
type Reply = { parts: Part[] | ((prevBody: string) => Part[]); delayMs?: number }

/** The ref of a control that the previous act reported under `appeared` (what the model does with a tool result). */
function appearedRef(body: string, label: string): string {
  const contents = (JSON.parse(body) as { contents: { parts: { functionResponse?: { response: { content: { appeared?: { ref: string; label?: string; component?: string }[] } } } }[] }[] }).contents
  const appeared = contents.flatMap((c) => c.parts).flatMap((p) => p.functionResponse?.response.content.appeared ?? [])
  const found = appeared.find((e) => e.component === 'button' && e.label === label)
  if (!found) throw new Error(`„${label}“ did not appear after the last act`)
  return found.ref
}
const act = (...steps: { ref: string; action: string; args?: unknown[] }[]): Part => ({ functionCall: { name: 'act', args: { steps } } })
const say = (text: string): Part => ({ text })

/** Gemini's streamGenerateContent (alt=sse) with one chunk. */
function sse(parts: Part[]) {
  const chunk = {
    candidates: [{ content: { role: 'model', parts }, finishReason: 'STOP', index: 0 }],
    usageMetadata: { promptTokenCount: 1, candidatesTokenCount: 1, totalTokenCount: 2 },
    modelVersion: 'mock',
  }
  return `data: ${JSON.stringify(chunk)}\r\n\r\n`
}

type Call = { body: string; at: number; failed?: boolean }

/** Scripted model: the n-th call gets replies[n]; every call is recorded (and whether the bar aborted it). */
async function mockModel(page: Page, replies: Reply[]) {
  const calls: Call[] = []
  const byRequest = new Map<Request, Call>()
  page.on('requestfailed', (req) => {
    const c = byRequest.get(req)
    if (c) c.failed = true
  })
  await page.route('**/api/ai/google/**', async (route) => {
    const call: Call = { body: route.request().postData() ?? '', at: Date.now() }
    calls.push(call)
    byRequest.set(route.request(), call)
    const reply = replies[calls.length - 1] ?? { parts: [say('(mock: no more replies)')] }
    if (reply.delayMs) await new Promise((r) => setTimeout(r, reply.delayMs))
    await route.fulfill({ status: 200, contentType: 'text/event-stream', body: sse(typeof reply.parts === 'function' ? reply.parts(call.body) : reply.parts) }).catch(() => undefined)
  })
  return calls
}

const bar = (page: Page) => page.locator('section[aria-label="Asistent"]')
const consoleErrors: string[] = []

async function start(page: Page, url: string) {
  page.on('console', (m) => {
    if (m.type() === 'error') consoleErrors.push(m.text())
  })
  await page.goto('/login')
  await page.locator('#userName').fill('lekar')
  await page.locator('#password').fill('Demo123!')
  await page.getByRole('button', { name: 'Přihlásit se' }).click()
  await expect(page.getByText('Odhlásit se')).toBeVisible()
  await page.goto(url)
  await page.getByRole('button', { name: /Zeptejte se asistenta/ }).click()
  await expect(page.locator('#ai-input')).toBeVisible()
  consoleErrors.length = 0 // the login page's 401 on /api/auth/me isn't ours
}

async function send(page: Page, text: string) {
  await page.locator('#ai-input').fill(text)
  await page.locator('#ai-input').press('Enter')
}

const waitForCalls = (calls: Call[], n: number) => expect.poll(() => calls.length, { timeout: 15_000 }).toBeGreaterThanOrEqual(n)

test.beforeEach(() => {
  consoleErrors.length = 0
})

test('1 · klik na položku menu uprostřed tahu → asistent se zastaví, další kroky už neudělá', async ({ page }) => {
  await start(page, '/')
  const calls = await mockModel(page, [
    { parts: [act({ ref: 'Filtr sérií', action: 'setValue', args: ['ReadyForPlanning'] })] },
    // Still "thinking" when the person clicks; if it ever came back, it would type into the search.
    { parts: [act({ ref: 'Hledat', action: 'setValue', args: ['Nagy'] })], delayMs: 6000 },
    { parts: [say('Hotovo.')] },
  ])
  await send(page, 'Ukaž série k plánování u Nagye.')
  await waitForCalls(calls, 2)
  await page.screenshot({ path: path.join(out, '1-before-click.png') })
  const clickedAt = Date.now()
  await page.getByRole('link', { name: /Moji pacienti/ }).click()
  await expect(bar(page).getByText(TAKEN_OVER)).toBeVisible()
  await expect(page).toHaveURL(/\/my\/patients/)
  await page.waitForTimeout(7000) // longer than the pending reply's delay
  await page.screenshot({ path: path.join(out, '1-taken-over.png') })
  expect(calls).toHaveLength(2)
  expect(calls[1].failed, 'the running model call was aborted').toBe(true)
  expect(calls.filter((c) => c.at > clickedAt)).toHaveLength(0)
  await expect(page.locator('#ai-input')).toBeVisible() // the bar is ready again
  expect(consoleErrors).toEqual([])
})

test('2 · změna selectu uprostřed tahu → zastaví se a další zpráva nese změnu', async ({ page }) => {
  await start(page, '/')
  const calls = await mockModel(page, [
    { parts: [say('Tohle by neměl nikdo vidět.')], delayMs: 6000 },
    { parts: [say('Vidím, že jste přepnuli přístroj.')] },
  ])
  await send(page, 'Které série čekají na plánování?')
  await waitForCalls(calls, 1)
  // The person picks a machine in „Přístroj“ while the agent is thinking.
  await page.getByRole('combobox', { name: 'Přístroj' }).click()
  await expect(bar(page).getByText(TAKEN_OVER)).toBeVisible()
  const option = page.getByRole('option').nth(1)
  const picked = ((await option.textContent()) ?? '').trim()
  await option.click()
  await page.screenshot({ path: path.join(out, '2-taken-over.png') })
  await expect(bar(page).getByText('Tohle by neměl nikdo vidět.')).toHaveCount(0)

  await send(page, 'Co jsem změnil?')
  await waitForCalls(calls, 2)
  await expect(bar(page).getByText('Vidím, že jste přepnuli přístroj.')).toBeVisible()
  const context = calls[1].body
  expect(context).toContain('uživatel převzal řízení')
  expect(context).toContain('Přístroj')
  expect(context).toContain('uživatel mezitím změnil: Přístroj')
  console.log(`picked: ${picked}; context: ${[...context.matchAll(/\[Přihlášen[^\]]*\]/g)].at(-1)?.[0]}`)
  await page.screenshot({ path: path.join(out, '2-next-answer.png') })
  expect(consoleErrors).toEqual([])
})

test('3 · karta čeká a člověk klikne na skutečné „Dokončit“ v panelu → uloženo jednou, asistent stojí', async ({ page }) => {
  await start(page, '/series/70')
  const writes: string[] = []
  page.on('request', (req) => {
    const u = new URL(req.url())
    if (u.pathname.startsWith('/api/') && !u.pathname.startsWith('/api/ai/') && !u.pathname.startsWith('/api/auth/') && req.method() !== 'GET')
      writes.push(`${req.method()} ${u.pathname}`)
  })
  // The done button's own ref: its label alone also matches the assignee select's description, so a bare name is ambiguous.
  const doneRef = await page.evaluate(() => {
    const agent = (window as unknown as { __uiAgent: { snapshot: () => { ref: string; label?: string; component?: string }[] } }).__uiAgent
    return agent.snapshot().find((e) => e.component === 'button' && e.label === 'Konturace je hotová')!.ref
  })
  const calls = await mockModel(page, [
    // Like the model: open the panel, choose who plans next (Dokončit stays disabled until someone or „Nikomu“ is chosen), then press it.
    { parts: [act({ ref: doneRef, action: 'press' }, { ref: 'Dál plánuje', action: 'setValue', args: [String(DAVID)] })] },
    // The panel's button is in the tool result of the step before (its bare label also matches the select and the done button).
    { parts: (body) => [act({ ref: appearedRef(body, 'Dokončit'), action: 'press' })] },
    { parts: [say('Uložil jsem to.')] },
    { parts: [say('Konturaci jste potvrdili vy.')] },
  ])
  await send(page, 'Konturace u Nagye je hotová.')
  const card = page.getByRole('alertdialog', { name: 'Potvrďte změnu' })
  // Opening the completion panel saves nothing, so the only card is the save itself. Its title is the panel button's
  // data-agent-confirm sentence (CompletionPanel.tsx). The test never approves it: that would be the
  // agent's save, not the person's.
  await expect(card).toBeVisible()
  await expect(card).toContainText('Dokončí krok Konturace')
  expect(writes).toEqual([])
  await page.screenshot({ path: path.join(out, '3-card-waiting.png') })
  // The person presses the page's own „Dokončit“ in the completion panel, not the card.
  await page.locator('main form').getByRole('button', { name: 'Dokončit', exact: true }).click()
  await expect(bar(page).getByText(TAKEN_OVER)).toBeVisible()
  await expect(card).toHaveCount(0)
  await page.waitForTimeout(1500)
  await page.screenshot({ path: path.join(out, '3-taken-over.png') })

  type Entry = { summary: string; actor: string }
  const completions = async () => {
    const res = await page.request.get('/api/series/70/history')
    return res.ok() ? ((await res.json()) as Entry[]).filter((h) => /^Konturace dokončena/.test(h.summary)) : []
  }
  await expect.poll(async () => (await completions()).length).toBe(1)
  const done = await completions()
  console.log(`writes: ${writes.join(', ')}; history: ${done.map((h) => `${h.summary} (${h.actor})`).join(' | ')}`)
  expect(done).toHaveLength(1)
  expect(writes).toHaveLength(2) // the completion and the Zakreslení date the panel saves with it
  expect(calls).toHaveLength(2) // the agent never got to the model call after its Dokončit press
  await expect(bar(page).getByText('Uložil jsem to.')).toHaveCount(0) // and so never claimed the save

  await send(page, 'Uložilo se to?')
  await waitForCalls(calls, 3)
  expect(calls[2].body).toContain('klik na „Dokončit“')
  expect(calls[2].body).toContain('uložil on, ne asistent')
  expect(writes).toHaveLength(2)
  expect(consoleErrors).toEqual([])
})

test('4 · scrollování a pohyb myši uprostřed tahu tah nezastaví', async ({ page }) => {
  await start(page, '/')
  const calls = await mockModel(page, [
    { parts: [act({ ref: 'Filtr sérií', action: 'setValue', args: ['ReadyForPlanning'] })], delayMs: 3000 },
    { parts: [say('Tady jsou série k plánování.')], delayMs: 1500 },
  ])
  await send(page, 'Které série čekají na plánování?')
  await waitForCalls(calls, 1)
  for (let i = 0; i < 6; i++) {
    await page.mouse.move(300 + i * 80, 300 + i * 30, { steps: 5 })
    await page.mouse.wheel(0, i % 2 ? -400 : 400)
    await page.waitForTimeout(150)
  }
  await page.keyboard.press('PageDown')
  await waitForCalls(calls, 2)
  for (let i = 0; i < 4; i++) await page.mouse.wheel(0, 300)
  await expect(bar(page).getByText('Tady jsou série k plánování.')).toBeVisible()
  await expect(bar(page).getByText(TAKEN_OVER)).toHaveCount(0)
  // The agent's step after the scrolling went through: the filter is set.
  expect(await page.evaluate(() => (window as unknown as { __uiAgent: { snapshot: () => { label?: string; value?: unknown }[] } }).__uiAgent.snapshot().find((e) => e.label === 'Filtr sérií')?.value)).toBe('ReadyForPlanning')
  await page.screenshot({ path: path.join(out, '4-not-stopped.png') })
  expect(consoleErrors).toEqual([])
})
