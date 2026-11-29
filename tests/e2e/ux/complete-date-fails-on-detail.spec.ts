import { expect, test } from '@playwright/test'
import { detailOf, seriesState, setupKonturace } from './completion-flow'
import { shot } from './helpers'

// Review M1 of #61: on the series detail the panel unmounts as soon as the step advances, so a failed date save
// (AC14) or a conflict (AC13) showed nothing. Both now raise a toast that stays and, for the date, can retry.
test('detail: date save fails after the step is done → persistent toast, retry saves only the date', async ({ browser, request }) => {
  const s = await setupKonturace(browser, request, 'Uxdetailchyba', { plannedPlanner: true })
  const page = s.page
  let completes = 0
  page.on('request', (r) => r.method() === 'POST' && /\/api\/steps\/\d+\/complete$/.test(r.url()) && completes++)
  await page.goto(`/series/${s.id}`)
  await page.getByRole('button', { name: 'Konturace je hotová' }).click()
  await page.route('**/api/series/*', (r) => (r.request().method() === 'PUT' ? r.abort() : r.continue()))
  await page.getByRole('button', { name: 'Dokončit', exact: true }).click()
  const failed = page.locator('[data-slot=toast]', { hasText: /Datum zakreslení se neuložilo/ })
  await expect(failed).toBeVisible()
  await expect(page.locator('#now-title')).toHaveText('Plánování') // the panel is gone, the toast is what is left
  await shot(page, 'detail-date-failed-toast')
  expect((await seriesState(page, s.id)).step('Contouring').status).toBe('Done')
  expect((await seriesState(page, s.id)).contouringDate).toBeNull()
  await page.waitForTimeout(6000) // longer than a normal toast
  await expect(failed).toBeVisible()
  await page.unroute('**/api/series/*')
  await failed.getByRole('button', { name: 'Zkusit znovu uložit datum' }).click()
  await expect(page.locator('[data-slot=toast-title]', { hasText: 'Datum zakreslení uloženo' })).toBeVisible()
  expect((await seriesState(page, s.id)).contouringDate).toBe('2026-09-11')
  expect(completes, 'the step is completed exactly once').toBe(1)
  await s.ctx.close()
})

test('detail: somebody completed the step first → toast says who, nothing is written', async ({ browser, request }) => {
  const s = await setupKonturace(browser, request, 'Uxdetailkonflikt', { plannedPlanner: true })
  const page = s.page
  await page.goto(`/series/${s.id}`)
  await page.getByRole('button', { name: 'Konturace je hotová' }).click()
  const other = await browser.newContext({ baseURL: test.info().project.use.baseURL })
  await other.request.post('/api/auth/login', { data: { userName: 'lekar', password: 'Demo123!' } })
  const konturace = (await detailOf(page, s.id)).steps.find((x) => x.step === 'Contouring')!
  expect((await other.request.post(`/api/steps/${konturace.id}/complete`, { data: { nextAssigneeUserId: null, reason: null } })).ok()).toBe(true)
  await other.close()
  await page.getByRole('button', { name: 'Dokončit', exact: true }).click()
  await expect(page.locator('[data-slot=toast]', { hasText: 'Krok už není otevřený' })).toBeVisible()
  await shot(page, 'detail-conflict-toast')
  expect((await seriesState(page, s.id)).contouringDate).toBeNull()
  await s.ctx.close()
})
