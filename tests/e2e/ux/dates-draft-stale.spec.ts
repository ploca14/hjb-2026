import { expect, test, type Browser, type Page } from '@playwright/test'
import { seriesState, setupKonturace } from './completion-flow'
import { shot } from './helpers'

// Review M1 of #62: a restored „Upravit termíny“ draft used to PUT all four fields, reverting dates somebody else
// changed in the meantime. Now only the fields the person touched are written, and a touched field that moved on the
// server is shown as a conflict with a choice.

async function otherSessionMovesStart(browser: Browser, id: number, iso: string) {
  const other = await browser.newContext({ baseURL: test.info().project.use.baseURL })
  await other.request.post('/api/auth/login', { data: { userName: 'lekar', password: 'Demo123!' } })
  const cur = (await (await other.request.get(`/api/series/${id}`)).json()) as { ctSimulationDate: string | null; contouringDate: string | null; note: string | null }
  const r = await other.request.put(`/api/series/${id}`, { data: { ctSimulationDate: cur.ctSimulationDate, contouringDate: cur.contouringDate, startDate: iso, note: cur.note, reason: null } })
  expect(r.ok(), await r.text()).toBe(true)
  await other.close()
}
const state = async (page: Page, id: number) => (await (await page.request.get(`/api/series/${id}`)).json()) as { startDate: string | null; note: string | null }
const typeStartDay = async (page: Page, day: string) => {
  await page.getByRole('dialog').getByRole('group').nth(2).locator('[role=spinbutton]').first().click()
  await page.keyboard.type(day)
}

test('restored draft touches only what the person changed: a start date moved meanwhile survives', async ({ browser, request }) => {
  const s = await setupKonturace(browser, request, 'Uxdatumstar', { startDate: '2026-09-16' })
  const page = s.page
  await page.goto(`/series/${s.id}`)
  await page.getByRole('button', { name: 'Upravit termíny' }).click()
  await page.getByRole('textbox', { name: 'Poznámka' }).fill('Pacient volal')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toBeHidden()
  await otherSessionMovesStart(browser, s.id, '2026-09-23')
  await page.reload()
  await page.getByRole('button', { name: 'Upravit termíny' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('Rozepsáno před')
  await expect(dialog.getByRole('alert')).toHaveCount(0)
  await expect(dialog.getByRole('group').nth(2).locator('[role=spinbutton]').first()).toHaveAttribute('aria-valuenow', '23') // the current start, not the draft's old one
  await dialog.getByRole('button', { name: 'Uložit data' }).click()
  await expect(dialog).toBeHidden()
  const now = await state(page, s.id)
  expect(now.startDate).toBe('2026-09-23')
  expect(now.note).toBe('Pacient volal')
  await s.ctx.close()
})

test('a field the person changed AND somebody else changed is a conflict, nothing is saved until they choose', async ({ browser, request }) => {
  const s = await setupKonturace(browser, request, 'Uxdatumkonflikt', { startDate: '2026-09-16' })
  const page = s.page
  await page.goto(`/series/${s.id}`)
  await page.getByRole('button', { name: 'Upravit termíny' }).click()
  await typeStartDay(page, '17')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toBeHidden()
  await otherSessionMovesStart(browser, s.id, '2026-09-23')
  await page.reload()
  await page.getByRole('button', { name: 'Upravit termíny' }).click()
  const dialog = page.getByRole('dialog')
  const alert = dialog.getByRole('alert')
  await expect(alert).toContainText('Zahájení: nyní 23. 9. 2026, vaše hodnota 17. 9. 2026')
  await expect(dialog.getByRole('button', { name: 'Uložit data' })).toBeDisabled()
  await shot(page, 'dates-draft-conflict')
  expect((await state(page, s.id)).startDate).toBe('2026-09-23')
  await alert.getByRole('button', { name: 'Použít moji' }).click()
  await expect(dialog.getByRole('alert')).toHaveCount(0)
  await dialog.getByRole('button', { name: 'Uložit data' }).click()
  await expect(dialog).toBeHidden()
  expect((await state(page, s.id)).startDate).toBe('2026-09-17')
  await s.ctx.close()
})

test('conflict found at save time: the series moved while the dialog was open', async ({ browser, request }) => {
  const s = await setupKonturace(browser, request, 'Uxdatumsave', { startDate: '2026-09-16' })
  const page = s.page
  await page.goto(`/series/${s.id}`)
  await page.getByRole('button', { name: 'Upravit termíny' }).click()
  const dialog = page.getByRole('dialog')
  await typeStartDay(page, '17')
  await otherSessionMovesStart(browser, s.id, '2026-09-23')
  await dialog.getByRole('button', { name: 'Uložit data' }).click()
  await expect(dialog.getByRole('alert')).toContainText('nyní 23. 9. 2026, vaše hodnota 17. 9. 2026')
  expect((await state(page, s.id)).startDate, 'the save was refused, not forced').toBe('2026-09-23')
  await dialog.getByRole('button', { name: 'Ponechat aktuální' }).click()
  await expect(dialog.getByRole('alert')).toHaveCount(0)
  expect((await state(page, s.id)).startDate).toBe('2026-09-23')
  await s.ctx.close()
})
