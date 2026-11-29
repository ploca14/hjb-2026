import { expect, test } from '@playwright/test'
import { detailOf, seriesState, setupKonturace } from './completion-flow'
import { shot } from './helpers'
import { budget, startTask } from './task-cost'

// Somebody else completes Konturace while the panel is open. The save is refused (409), the panel says who finished
// the step and keeps what was typed; no date is written unless the person chooses „Přepsat datum“.
// Measured: open + confirm = 2 clicks, 1 screen, 1 mutation (the refused complete), KLM 2.40 s.
// Budget = measured + 20 %: clicks 3 (rounded up), screens 1, KLM 2.88 s.
test('UX task: the step was completed meanwhile: conflict state keeps the typed values, nothing is overwritten', async ({ browser, request }) => {
  const s = await setupKonturace(browser, request, 'Uxkonflikt', { plannedPlanner: true })
  const page = s.page
  const t = startTask(page, 'complete-conflict')
  await t.click(page.getByRole('row').filter({ hasText: s.shown }).getByRole('button', { name: /^Hotovo / }))
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('combobox')).toHaveText(new RegExp(`^${s.fyzik.displayName}`))

  // A colleague (second session, same role) finishes the step first, without a date.
  const other = await browser.newContext({ baseURL: test.info().project.use.baseURL })
  await other.request.post('/api/auth/login', { data: { userName: 'lekar', password: 'Demo123!' } })
  const konturace = (await detailOf(page, s.id)).steps.find((x) => x.step === 'Contouring')!
  const done = await other.request.post(`/api/steps/${konturace.id}/complete`, { data: { nextAssigneeUserId: null, reason: null } })
  expect(done.ok()).toBe(true)
  await other.close()

  await t.click(dialog.getByRole('button', { name: 'Dokončit', exact: true }))
  await expect(dialog).toContainText('Krok už není otevřený')
  await expect(dialog).toContainText('Vaše zadání zůstalo zachováno')
  await expect(dialog.getByRole('button', { name: 'Přepsat datum' })).toBeVisible()
  const cost = t.finish()
  await shot(page, 'complete-conflict')
  expect((await seriesState(page, s.id)).contouringDate, 'no date written by the refused save').toBeNull()
  budget(cost, { maxClicks: 3, maxScreens: 1, maxKlmSeconds: 2.88 })
  await s.ctx.close()
})
