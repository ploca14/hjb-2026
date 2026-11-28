import { expect, test, type Page, type Route } from '@playwright/test'
import { copyFileSync, mkdirSync } from 'node:fs'
import path from 'node:path'
import { freshBackend, stopBackend } from './stack'

// What the assistant filled stays marked until it's saved, and the person can put it back: one field with the × that
// shows on hover or focus, or all of them with „Zrušit vyplněné asistentem (n)“, by mouse and by keyboard (Tab from a
// field to its ×, after the last field's × the chip, Enter/Space). A scripted model fills „Nová série“ (new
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

test('vyplněná pole: zvýraznění → × u jednoho pole → Zrušit vše → klávesnice → Nová konverzace', async ({ page }) => {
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

  // 4. The next message tells the model what the person put back; it fills again.
  let told = ''
  page.on('request', (r) => {
    if (r.url().includes('/api/ai/google/')) told ||= r.postData() ?? ''
  })
  await ask(page, 'Vyplň to znovu.')
  expect(told).toContain('uživatel vrátil hodnotu vyplněnou asistentem')
  await expect(marks).toHaveCount(3)

  // 5. Keyboard: a marked field says it was filled by the assistant; Tab goes field → its × → (after the last field)
  // the chip → on to what follows the field, Shift+Tab back the same way; Enter on a × and Space on the chip undo.
  await page.mouse.move(5, 5)
  // Fold the conversation so the screenshots show the form, not the bar over it.
  await page.locator('section[aria-label="Asistent"]').getByRole('button', { name: 'Skrýt konverzaci' }).click()
  const surname2 = dialog.getByLabel('Příjmení', { exact: true })
  const name2 = dialog.getByLabel('Jméno', { exact: true })
  await expect(surname2).toHaveAccessibleDescription(/Vyplnil asistent/)
  await expect(name2).toHaveAccessibleDescription(/Vyplnil asistent/)
  await surname2.focus()
  await page.keyboard.press('Tab')
  const xSurname = page.getByRole('button', { name: 'Vrátit původní hodnotu: Příjmení' })
  await expect(xSurname).toBeFocused()
  const ring = (e: Element) => e.matches(':focus-visible') && getComputedStyle(e).outlineStyle !== 'none'
  expect(await xSurname.evaluate(ring), 'focus ring on the ×').toBe(true)
  await page.screenshot({ path: path.join(dir, '5-klavesnice-x-fokus.png'), clip: (await dialog.boundingBox())! })
  await page.keyboard.press('Shift+Tab')
  await expect(surname2).toBeFocused()
  await page.keyboard.press('Tab')
  await page.keyboard.press('Tab')
  await expect(name2, 'after the × the next field').toBeFocused()
  await page.keyboard.press('Tab')
  const xName = page.getByRole('button', { name: 'Vrátit původní hodnotu: Jméno' })
  await expect(xName).toBeFocused()
  await page.keyboard.press('Tab')
  const chip3 = page.getByRole('button', { name: 'Zrušit vyplněné asistentem (3)' })
  await expect(chip3, 'the chip after the last field').toBeFocused()
  await expect(page.locator('[data-filled-field].outline-2')).toHaveCount(3)
  expect(await chip3.evaluate(ring), 'focus ring on the chip').toBe(true)
  await page.screenshot({ path: path.join(dir, '6-klavesnice-chip-fokus.png'), clip: (await dialog.boundingBox())! })
  await page.keyboard.press('Tab')
  const afterName = await page.evaluate(() => {
    const a = document.activeElement
    return { inOverlay: !!a?.closest('[data-filled-fields]'), inDialog: !!a?.closest('[role=dialog]'), text: a?.textContent ?? '' }
  })
  expect(afterName, 'Tab after the chip goes on in the dialog').toMatchObject({ inOverlay: false, inDialog: true })
  await page.keyboard.press('Shift+Tab')
  await expect(chip3).toBeFocused()
  await page.keyboard.press('Shift+Tab')
  await expect(xName).toBeFocused()
  await page.keyboard.press('Shift+Tab')
  await expect(name2).toBeFocused()
  // Enter on Příjmení's × empties just that field and puts focus back into it.
  await surname2.focus()
  await page.keyboard.press('Tab')
  await expect(xSurname).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(surname2).toHaveValue('')
  await expect(name2).toHaveValue('Jan')
  await expect(marks).toHaveCount(2)
  await expect(surname2).toBeFocused()
  await expect(surname2).not.toHaveAccessibleDescription(/Vyplnil asistent/)
  // Space on the chip puts back the rest.
  await name2.focus()
  await page.keyboard.press('Tab')
  await page.keyboard.press('Tab')
  await expect(page.getByRole('button', { name: 'Zrušit vyplněné asistentem (2)' })).toBeFocused()
  await page.keyboard.press('Space')
  await expect(marks).toHaveCount(0)
  await expect(dialog).toBeVisible()

  // 6. Filled again, „Nová konverzace“ drops the marks and leaves the values.
  await ask(page, 'Vyplň to ještě jednou.')
  await expect(marks).toHaveCount(3)
  await page.locator('section[aria-label="Asistent"]').getByRole('button', { name: 'Nová konverzace' }).click()
  await expect(marks).toHaveCount(0)
  await expect(dialog.getByLabel('Jméno', { exact: true })).toHaveValue('Jan')

  expect(errors, 'console errors').toEqual([])
  const video = await page.video()?.path()
  await page.close()
  if (video) copyFileSync(video, path.join(dir, 'flow.webm'))
})
