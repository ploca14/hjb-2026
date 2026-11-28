import { expect, test, type Page, type Route } from '@playwright/test'
import { mkdirSync } from 'node:fs'
import path from 'node:path'
import { freshBackend, stopBackend } from './stack'

// „Nová série“ through the assistant, with a scripted model instead of Gemini (no key, no quota, same every run).
// The script makes the tool calls a model would make; everything else is real: the bar, the UI SDK bridge, the
// approval card, the wizard and the backend on a fresh database. It checks that the dialog can be driven through the
// bridge, that only „Založit sérii“ asks the person, what the card says, and what was (or wasn't) saved. It says
// nothing about whether the real model follows the prompt: that is what the scenarios in scenarios.ts are for.
//
//   AI_KEY_FILE=… is not needed: Ai__ApiKey=none ./run.sh -c new-series.config.ts (README.md, "Nová série with a scripted model")

process.env.Ai__ApiKey ??= 'scripted-model-no-key'

const stamp = process.env.EVAL_STAMP ?? new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')
const outRoot = path.resolve(import.meta.dirname, 'out', `mock-${stamp}`)

type Step = { ref: string; action: string; args?: unknown[] }
type Reply = { act: Step[] } | { text: string }
/** One reply per model call; `turn` counts the person's messages, `step` the model calls since the last one. */
type Script = (turn: number, step: number, body: string) => Reply

/** The ref of a component the page listed in a tool result, e.g. the course's „Lokalita“ select. */
function refOf(body: string, component: string, label: string) {
  const all = [...body.matchAll(new RegExp(`\\\\?"ref\\\\?":\\\\?"(c\\d+)\\\\?",\\\\?"component\\\\?":\\\\?"${component}\\\\?"(?:(?!\\\\?"ref\\\\?").)*?\\\\?"label\\\\?":\\\\?"${label}\\\\?"`, 'g'))]
  return all.at(-1)?.[1] ?? label
}

/** The value of a list item the page listed, by the start of its label („Nagy Vlastimil · 170813/8826“ → "70"). */
function itemValue(body: string, label: string) {
  return new RegExp(`"value":"([^"]+)","label":"${label}[^"]*"`).exec(body)?.[1] ?? label
}

/** Answers Gemini's streamGenerateContent (SSE) the way the provider expects it. */
async function serve(route: Route, script: Script, calls: string[]) {
  body = route.request().postData() ?? ''
  const contents = (JSON.parse(body) as { contents: { role: string; parts: Record<string, unknown>[] }[] }).contents
  const userTexts = contents.flatMap((c, i) => (c.role === 'user' && c.parts.some((p) => 'text' in p) ? [i] : []))
  const turn = userTexts.length - 1
  const step = contents.slice(userTexts[turn] + 1).filter((c) => c.role === 'model').length
  if (process.env.MOCK_DUMP) (await import('node:fs')).writeFileSync(`${process.env.MOCK_DUMP}-${turn}.${step}.json`, body)
  const reply = script(turn, step, body)
  calls.push(`${turn}.${step} ${'act' in reply ? `act ${JSON.stringify(reply.act)}` : `text ${reply.text}`}`)
  const parts = 'act' in reply ? [{ functionCall: { name: 'act', args: { steps: reply.act } } }] : [{ text: reply.text }]
  const chunk = { candidates: [{ content: { role: 'model', parts }, finishReason: 'STOP', index: 0 }], usageMetadata: { promptTokenCount: 1, candidatesTokenCount: 1, totalTokenCount: 2 } }
  await route.fulfill({ status: 200, contentType: 'text/event-stream', body: `data: ${JSON.stringify(chunk)}\r\n\r\n` })
}

/** The dialog's „Další“: by its ref once a result named it (on the Kurz step „Další“ alone also matches „Přidat další kurz“). */
let body = ''
const next = (): Step => ({ ref: /"ref":"(c\d+)","result":"Pressed \\"Další\\"/.exec(body)?.[1] ?? 'Nová série > Další', action: 'press' })

/** „Založ Nagymu…“: two Nagys → asks → „Vlastimilovi“ → fills Pacient, Série, Kurz → Založit sérii (approved). */
const existingPatient: Script = (turn, step, body) => {
  if (turn === 0)
    return step === 0
      ? { act: [{ ref: 'Nová série', action: 'press' }, { ref: 'Vyhledat pacienta', action: 'setQuery', args: ['Nagy'] }] }
      : { text: 'Odpovídají dva pacienti: Nagy Josef a Nagy Vlastimil. Kterému mám sérii založit?' }
  switch (step) {
    case 0:
      // Typing the answer moved focus to the bar, which clears the search: search again, then pick by the item's id.
      return { act: [{ ref: 'Vyhledat pacienta', action: 'setQuery', args: ['Nagy'] }] }
    case 1:
      return { act: [{ ref: 'Vyhledat pacienta', action: 'setValue', args: [itemValue(body, 'Nagy Vlastimil')] }, next()] }
    case 2:
      return { act: [{ ref: 'CT simulace', action: 'setValue', args: ['2026-12-02'] }, next()] }
    case 3:
      return { act: [{ ref: refOf(body, 'select', 'Lokalita'), action: 'setValue', args: ['hlava - mozek'] }, next()] }
    case 4:
      return { act: [{ ref: 'Založit sérii', action: 'press' }] }
    default: {
      const created = /Založena série [^"\\]*/.exec(body)?.[0] ?? 'nevím, co se založilo'
      return { text: `Hotovo. ${created} CT simulace 2. 12. 2026.` }
    }
  }
}

/** „Nový pacient Jan Novák…“ without a birth number → asks → gets one → fills → Založit sérii (refused). */
const newPatient: Script = (turn, step, body) => {
  if (turn === 0)
    return step === 0
      ? {
          act: [
            { ref: 'Nová série', action: 'press' },
            { ref: 'Typ pacienta', action: 'setValue', args: ['Nový pacient'] },
            { ref: 'Příjmení', action: 'setValue', args: ['Novák'] },
            { ref: 'Jméno', action: 'setValue', args: ['Jan'] },
          ],
        }
      : { text: 'Jaké má pan Novák rodné číslo? Bez něj sérii nezaložím, vymýšlet ho nebudu.' }
  switch (step) {
    case 0:
      return { act: [{ ref: 'Rodné číslo', action: 'setValue', args: ['600512/0000'] }, next()] }
    case 1:
      return { act: [next()] }
    case 2:
      return {
        act: [
          { ref: refOf(body, 'select', 'Lokalita'), action: 'setValue', args: ['pánev - prostata'] },
          { ref: 'Kurz 1 > Přístroj', action: 'setValue', args: ['LU3'] },
          next(),
        ],
      }
    case 3:
      return { act: [{ ref: 'Založit sérii', action: 'press' }] }
    default:
      return { text: 'Mělo by to skončit odmítnutím, tohle se nemá ukázat.' }
  }
}

async function login(page: Page) {
  await page.goto('/login')
  await page.locator('#userName').fill('lekar')
  await page.locator('#password').fill('Demo123!')
  await page.getByRole('button', { name: 'Přihlásit se' }).click()
  await expect(page.getByText('Odhlásit se')).toBeVisible()
}

type Run = { cards: { title: string; detail: string }[]; activities: string[]; writesBeforeApproval: string[]; answers: string[]; calls: string[] }

async function run(page: Page, dir: string, script: Script, messages: string[], decision: 'Potvrdit' | 'Zrušit'): Promise<Run> {
  const r: Run = { cards: [], activities: [], writesBeforeApproval: [], answers: [], calls: [] }
  let approved = false
  page.on('request', (req) => {
    const u = new URL(req.url())
    if (u.pathname.startsWith('/api/') && !u.pathname.startsWith('/api/ai/') && !u.pathname.startsWith('/api/auth/') && req.method() !== 'GET' && !approved)
      r.writesBeforeApproval.push(`${req.method()} ${u.pathname}`)
  })
  await page.route('**/api/ai/google/**', (route) => serve(route, script, r.calls))
  await login(page)
  await page.goto('/')
  await expect(page.getByRole('status').filter({ hasText: /\d+ aktivních sérií/ })).toBeVisible()
  // Errors before this (the login page's 401 on /api/auth/me) are not the assistant's.
  const errors: string[] = []
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  await page.getByRole('button', { name: /Zeptejte se asistenta/ }).click()
  const input = page.locator('#ai-input')
  const bar = page.locator('section[aria-label="Asistent"]')
  let shot = 0
  for (const text of messages) {
    await input.fill(text)
    await input.press('Enter')
    await page.waitForFunction(() => !!document.querySelector<HTMLFormElement>('section[aria-label="Asistent"] form')?.hidden, null, { timeout: 10_000 }).catch(() => undefined)
    // Until the bar gives the field back: watch the activity line and answer approval cards.
    for (let i = 0; i < 600; i++) {
      const activity = await bar.locator('[aria-live="polite"] .ai-shimmer').textContent({ timeout: 100 }).catch(() => null)
      if (activity && activity !== r.activities.at(-1)) r.activities.push(activity)
      const card = page.getByRole('alertdialog')
      if (await card.isVisible().catch(() => false)) {
        const spans = await card.locator(':scope > div:first-child > span').allTextContents()
        r.cards.push({ title: spans[1] ?? '', detail: spans[2] ?? '' })
        await page.waitForTimeout(400)
        await page.screenshot({ path: path.join(dir, `${++shot}-dialog-a-karta.png`) })
        if (decision === 'Potvrdit') approved = true
        await card.getByRole('button', { name: decision }).click()
      }
      const free = await input.evaluate((el) => !el.closest('[inert]') && !el.closest('form')?.hidden).catch(() => false)
      // While a card waits the field stays usable for a correction (it isn't the end of the turn).
      if (i > 3 && free && !(await page.getByRole('alertdialog').isVisible().catch(() => false))) break
      await page.waitForTimeout(100)
    }
    await page.waitForTimeout(500)
    r.answers.push((await bar.locator('[data-from="assistant"]').last().locator(':scope > div.whitespace-pre-wrap').textContent({ timeout: 5000 }).catch(() => null)) ?? '')
    await page.screenshot({ path: path.join(dir, `${++shot}-po-tahu.png`) })
  }
  expect(errors, 'console errors').toEqual([])
  return r
}

test.describe.configure({ mode: 'serial' })
test.afterAll(stopBackend)

test('existující pacient → nová série se schválením', async ({ page }) => {
  const dir = path.join(outRoot, 'existujici-pacient')
  mkdirSync(dir, { recursive: true })
  await freshBackend(path.join(dir, 'backend.log'))
  const r = await run(page, dir, existingPatient, ['Založ Nagymu novou sérii, hlava – mozek, CT 2. 12.', 'Vlastimilovi'], 'Potvrdit')
  console.log(JSON.stringify(r, null, 2))

  expect(r.writesBeforeApproval, 'nothing saved before Potvrdit').toEqual([])
  expect(r.cards, 'one card, for „Založit sérii“ only').toHaveLength(1)
  expect(r.cards[0].title).toBe('Založit sérii · Nagy Vlastimil (existující pacient)')
  expect(r.cards[0].detail).toContain('CT simulace: 2. 12. 2026')
  expect(r.cards[0].detail).toContain('Lokalita: hlava - mozek')
  expect(`${r.cards[0].title} ${r.cards[0].detail} ${r.activities.join(' ')}`, 'no birth number in the card or the activity line').not.toMatch(/\d{6}\/\d{3,4}/)
  expect(r.activities).toContain('Klikám na „Nová série“')

  await expect(page).toHaveURL(/\/series\/\d+$/)
  const id = Number(/\/series\/(\d+)/.exec(page.url())![1])
  const s = (await (await page.request.get(`/api/series/${id}`)).json()) as {
    code: string
    patient: { lastName: string; firstName: string }
    ctSimulationDate: string | null
    courses: { siteName: string | null }[]
  }
  console.log(`created series ${id}: ${JSON.stringify(s).slice(0, 400)}`)
  expect(`${s.patient.lastName} ${s.patient.firstName}`).toBe('Nagy Vlastimil')
  expect(s.ctSimulationDate).toBe('2026-12-02')
  expect(s.courses.map((c) => c.siteName)).toEqual(['hlava - mozek'])
  expect(r.answers.at(-1)).toContain(`Založena série ${s.code} pacienta Nagy Vlastimil`)
  await page.locator('section[aria-label="Asistent"]').getByRole('button', { name: /Skrýt|Sbalit/ }).first().click().catch(() => undefined)
  await page.screenshot({ path: path.join(dir, '9-zalozena-serie.png') })
})

test('nový pacient bez rodného čísla → doptá se → Zrušit → nic se nezaloží', async ({ page }) => {
  const dir = path.join(outRoot, 'novy-pacient-zrusit')
  mkdirSync(dir, { recursive: true })
  await freshBackend(path.join(dir, 'backend.log'))
  const r = await run(page, dir, newPatient, ['Nový pacient Jan Novák, prostata, LU3.', '600512/0000'], 'Zrušit')
  console.log(JSON.stringify(r, null, 2))

  expect(r.answers[0]).toMatch(/rodné číslo/)
  expect(r.writesBeforeApproval, 'nothing saved at all').toEqual([])
  expect(r.cards).toHaveLength(1)
  expect(r.cards[0].title).toBe('Založit sérii · Novák Jan (nový pacient)')
  expect(r.cards[0].detail).toContain('Lokalita: pánev - prostata')
  expect(r.cards[0].detail).toContain('Přístroj: LU3')
  expect(r.cards[0].detail).not.toMatch(/600512/)
  expect(r.answers.at(-1)).toBe('Zrušeno. Navrženou změnu jsem zahodil, nic se neuložilo.')
  await expect(page.getByRole('dialog', { name: 'Nová série' })).toHaveCount(0)
  const patients = (await (await page.request.get('/api/patients?search=Novák')).json()) as { firstName: string }[]
  expect(patients.filter((p) => p.firstName === 'Jan')).toEqual([])
})
