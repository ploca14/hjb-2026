import { expect, test, type Browser, type Page } from '@playwright/test'
import { detailOf, seriesState, setupPlanning } from './completion-flow'
import { shot } from './helpers'

// Review M1 / M2 of #64: the technique save must not rewrite the course from cached data (it reverted another user's
// machine change), and a failed completion after the technique was stored must say that it was stored.

async function otherSessionMovesMachine(browser: Browser, page: Page, seriesId: number) {
  const lookups = (await (await page.request.get('/api/lookups')).json()) as { machines: { id: number }[] }
  const machineId = lookups.machines[0]!.id
  const other = await browser.newContext({ baseURL: test.info().project.use.baseURL })
  await other.request.post('/api/auth/login', { data: { userName: 'fyzik', password: 'Demo123!' } })
  const c = (await detailOf(page, seriesId)).courses[0]! as unknown as { id: number; siteId: number | null; techniqueId: number | null; isPlanned: boolean; isVerified: boolean; isActive: boolean; note: string | null; version: string }
  const r = await other.request.put(`/api/courses/${c.id}`, {
    data: { siteId: c.siteId, techniqueId: c.techniqueId, machineId, isPlanned: c.isPlanned, isVerified: c.isVerified, isActive: c.isActive, note: c.note, reason: 'Přesun při poruše', version: c.version },
  })
  expect(r.ok(), await r.text()).toBe(true)
  await other.close()
  return machineId
}
const course = async (page: Page, id: number) => (await detailOf(page, id)).courses[0]! as unknown as { techniqueId: number | null; machineId: number | null }

test('panel: the technique save keeps a machine another user set meanwhile', async ({ browser, request }) => {
  const s = await setupPlanning(browser, request, 'Uxstroj', { techniqueId: null, plannedSteps: ['Verification', 'RecordAndVerify'] })
  const page = s.page
  await page.getByRole('row').filter({ hasText: s.shown }).getByRole('button', { name: /^Hotovo / }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('combobox').first().click()
  await page.getByRole('option', { name: /^3DCRT/ }).click()
  const machineId = await otherSessionMovesMachine(browser, page, s.id) // after the panel was opened with the old data
  await dialog.getByRole('button', { name: 'Dokončit', exact: true }).click()
  await expect(dialog).toBeHidden()
  const c = await course(page, s.id)
  expect(c.techniqueId).toBe(1)
  expect(c.machineId, 'the other user\'s machine is kept').toBe(machineId)
  await s.ctx.close()
})

test('Doplnit techniku: the same, from the Kurzy tab', async ({ browser, request }) => {
  const s = await setupPlanning(browser, request, 'Uxstrojb', { techniqueId: null, plannedSteps: ['Verification'] })
  const page = s.page
  await page.goto(`/series/${s.id}`)
  const picker = page.getByRole('combobox', { name: /^Technika kurzu/ })
  await expect(picker).toBeVisible()
  const machineId = await otherSessionMovesMachine(browser, page, s.id)
  await picker.click()
  await page.getByRole('option', { name: /^IMRT/ }).click()
  await expect(page.locator('[data-slot=toast-title]', { hasText: 'technika IMRT' })).toBeVisible()
  const c = await course(page, s.id)
  expect(c.techniqueId).toBe(2)
  expect(c.machineId).toBe(machineId)
  await s.ctx.close()
})

test('a failed completion after the technique was stored says so, and the retry does not store it again', async ({ browser, request }) => {
  const s = await setupPlanning(browser, request, 'Uxcastecna', { techniqueId: null, plannedSteps: ['Verification', 'RecordAndVerify'] })
  const page = s.page
  let coursePuts = 0
  page.on('request', (r) => r.method() === 'PUT' && /\/api\/courses\/\d+$/.test(r.url()) && coursePuts++)
  await page.getByRole('row').filter({ hasText: s.shown }).getByRole('button', { name: /^Hotovo / }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('combobox').first().click()
  await page.getByRole('option', { name: /^3DCRT/ }).click()
  await page.route('**/api/steps/*/complete', (r) => r.abort())
  await dialog.getByRole('button', { name: 'Dokončit', exact: true }).click()
  await expect(dialog).toContainText('Technika kurzu C1.1 je už uložená, ale krok se nepodařilo dokončit')
  await expect(dialog).not.toContainText('Nic se nezměnilo')
  await expect(dialog.getByRole('combobox').first()).toContainText('3DCRT') // the field is still there
  await shot(page, 'technique-saved-complete-failed')
  expect((await course(page, s.id)).techniqueId).toBe(1)
  expect((await seriesState(page, s.id)).step('Planning').status).toBe('Open')
  await page.unroute('**/api/steps/*/complete')
  await dialog.getByRole('button', { name: 'Zkusit znovu' }).click()
  await expect(dialog).toBeHidden()
  expect((await seriesState(page, s.id)).step('Planning').status).toBe('Done')
  expect(coursePuts, 'the technique was stored once').toBe(1)
  await s.ctx.close()
})
