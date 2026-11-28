import { expect, test, type Page, type Route } from '@playwright/test'
import { copyFileSync, mkdirSync } from 'node:fs'
import path from 'node:path'
import { freshBackend, stopBackend } from './stack'

// What the assistant filled stays marked until it's saved, and the person can put it back: one field with the × that
// shows on hover, or all of them with „Zrušit vyplněné asistentem (n)“. A scripted model fills „Nová série“ (new
// patient: Typ pacienta, Příjmení, Jméno) and asks for the birth number; the rest is real (bar, bridge, dialog).
//
//   Ai__ApiKey=none EVAL_DB=RtCareFlow_undo_eval ./run.sh -c filled-fields.config.ts

process.env.Ai__ApiKey ??= 'scripted-model-no-key'

const stamp = process.env.EVAL_STAMP ?? new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')
const dir = path.resolve(import.meta.dirname, 'out', `filled-${stamp}`)

type Step = { ref: string; action: string; args?: unknown[] }
type Reply = { act: Step[] } | { text: string }

const fill: Step[] = [
  { ref: 'Typ pacienta', action: 'setValue', args: ['Nový pacient'] },
  { ref: 'Příjmení', action: 'setValue', args: ['Novák'] },
  { ref: 'Jméno', action: 'setValue', args: ['Jan'] },
]
const QUESTION = 'Jaké má pan Novák rodné číslo? Bez něj sérii nezaložím.'

/** Turn 0 opens „Nová série“ and fills it; turn 1 („vyplň to znovu“) fills it again. Both end with the question. */
function script(turn: number, step: number): Reply {
  if (step > 0) return { text: QUESTION }
  return { act: turn === 0 ? [{ ref: 'Nová série', action: 'press' }, ...fill] : fill }
}

async function serve(route: Route) {
  const body = route.request().postData() ?? ''
  const contents = (JSON.parse(body) as { contents: { role: string; parts: Record<string, unknown>[] }[] }).contents
  const userTexts = contents.flatMap((c, i) => (c.role === 'user' && c.parts.some((p) => 'text' in p) ? [i] : []))
  const turn = userTexts.length - 1
  const step = contents.slice(userTexts[turn] + 1).filter((c) => c.role === 'model').length
  const reply = script(turn, step)
  const parts = 'act' in reply ? [{ functionCall: { name: 'act', args: { steps: reply.act } } }] : [{ text: reply.text }]
  const chunk = { candidates: [{ content: { role: 'model', parts }, finishReason: 'STOP', index: 0 }], usageMetadata: { promptTokenCount: 1, candidatesTokenCount: 1, totalTokenCount: 2 } }
  await route.fulfill({ status: 200, contentType: 'text/event-stream', body: `data: ${JSON.stringify(chunk)}\r\n\r\n` })
}

async function ask(page: Page, text: string) {
  const input = page.locator('#ai-input')
  await input.fill(text)
  await input.press('Enter')
  await expect(page.locator('section[aria-label="Asistent"] [data-from="assistant"]').last()).toContainText(QUESTION, { timeout: 30_000 })
  await expect(input).toBeEditable()
}

test.afterAll(stopBackend)

test('vyplněná pole: zvýraznění → × u jednoho pole → Zrušit vše → Nová konverzace', async ({ page }) => {
  mkdirSync(dir, { recursive: true })
  await freshBackend(path.join(dir, 'backend.log'))
  await page.route('**/api/ai/google/**', serve)
  await page.goto('/login')
  await page.locator('#userName').fill('lekar')
  await page.locator('#password').fill('Demo123!')
  await page.getByRole('button', { name: 'Přihlásit se' }).click()
  await expect(page.getByRole('status').filter({ hasText: /\d+ aktivních sérií/ })).toBeVisible()
  const errors: string[] = []
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))

  await page.getByRole('button', { name: /Zeptejte se asistenta/ }).click()
  await ask(page, 'Nový pacient Jan Novák, prostata.')

  const dialog = page.getByRole('dialog', { name: 'Nová série' })
  const surname = dialog.getByLabel('Příjmení', { exact: true })
  const name = dialog.getByLabel('Jméno', { exact: true })
  await expect(surname).toHaveValue('Novák')
  await expect(name).toHaveValue('Jan')

  // 1. Every filled field is marked, the chip counts them, and no × shows until a field is hovered.
  const marks = page.locator('[data-filled-field]')
  await expect(marks).toHaveCount(3)
  await expect(page.locator('[data-filled-field="Příjmení"]')).toBeVisible()
  await expect(page.locator('[data-filled-field="Jméno"]')).toBeVisible()
  const chip = page.getByRole('button', { name: 'Zrušit vyplněné asistentem (3)' })
  await expect(chip).toBeVisible()
  const undoOne = page.getByRole('button', { name: /^Vrátit původní hodnotu/ })
  await page.mouse.move(5, 5)
  await expect(undoOne).toHaveCount(0)
  await page.screenshot({ path: path.join(dir, '1-zvyraznena-pole.png') })

  // 2. Hovering „Příjmení“ shows its × (with the tooltip); clicking it empties only that field.
  await surname.hover()
  const x = page.getByRole('button', { name: 'Vrátit původní hodnotu: Příjmení' })
  await expect(x).toBeVisible()
  await expect(undoOne).toHaveCount(1)
  await x.hover()
  await expect(page.getByText('Vrátit původní hodnotu', { exact: true })).toBeVisible()
  await page.screenshot({ path: path.join(dir, '2-hover-x-u-pole.png') })
  await x.click()
  await expect(surname).toHaveValue('')
  await expect(name).toHaveValue('Jan')
  await expect(page.locator('[data-filled-field="Příjmení"]')).toHaveCount(0)
  await expect(marks).toHaveCount(2)
  await expect(page.getByRole('button', { name: 'Zrušit vyplněné asistentem (2)' })).toBeVisible()
  // The dialog didn't take the click as a cancel, and the bar didn't treat it as an error.
  await expect(dialog).toBeVisible()

  // 3. Hovering the chip lights up every marked field; clicking it puts all of them back.
  const chip2 = page.getByRole('button', { name: 'Zrušit vyplněné asistentem (2)' })
  await chip2.hover()
  await expect(page.locator('[data-filled-field].outline-2')).toHaveCount(2)
  await page.screenshot({ path: path.join(dir, '3-hover-zrusit-vse.png') })
  await chip2.click()
  await expect(marks).toHaveCount(0)
  await expect(page.getByRole('button', { name: /Zrušit vyplněné asistentem/ })).toHaveCount(0)
  // Typ pacienta went back to „Existující pacient“, so the new-patient fields are gone with it.
  await expect(name).toHaveCount(0)
  await expect(dialog).toBeVisible()
  await page.screenshot({ path: path.join(dir, '4-po-zrusit-vse.png') })

  // 4. The next message tells the model what the person put back; it fills again, „Nová konverzace“ drops the marks.
  let told = ''
  page.on('request', (r) => {
    if (r.url().includes('/api/ai/google/')) told ||= r.postData() ?? ''
  })
  await ask(page, 'Vyplň to znovu.')
  expect(told).toContain('uživatel vrátil hodnotu vyplněnou asistentem')
  await expect(marks).toHaveCount(3)
  await page.locator('section[aria-label="Asistent"]').getByRole('button', { name: 'Nová konverzace' }).click()
  await expect(marks).toHaveCount(0)
  await expect(dialog.getByLabel('Jméno', { exact: true })).toHaveValue('Jan')

  expect(errors, 'console errors').toEqual([])
  const video = await page.video()?.path()
  await page.close()
  if (video) copyFileSync(video, path.join(dir, 'flow.webm'))
})
