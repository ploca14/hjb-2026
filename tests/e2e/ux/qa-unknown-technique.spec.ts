import { expect, test } from '@playwright/test'
import { seriesState, setupPlanning } from './completion-flow'
import { shot } from './helpers'

// AC9: a course without technique. Nowhere does the app say „nevyžaduje“: the task row has a warn chip, the O cell a warn
// dot with „QA nelze určit“, the detail says „QA zatím neurčeno: chybí technika“. Completing Plánování anyway keeps QA open.
test('QA unknown: chip on the row, warn dot on O, detail says neurčeno, never nevyžaduje', async ({ browser, request }) => {
  const s = await setupPlanning(browser, request, 'Uxneurceno', { techniqueId: null, plannedSteps: ['Verification'] })
  const page = s.page
  const r = page.getByRole('row').filter({ hasText: s.shown })
  await expect(r).toContainText('technika nezadána')
  await expect(r).toContainText('Ověření (QA)')
  await expect(r).not.toContainText('nevyžaduje')
  await expect(r.locator('[aria-label^="O:"]')).toHaveAttribute('aria-label', /QA nelze určit, doplňte techniku/)
  await shot(page, 'qa-unknown-row')

  await r.getByText(s.shown).click()
  await expect(page).toHaveURL(/\/series\/\d+/)
  await expect(page.getByText('QA zatím neurčeno: chybí technika').first()).toBeVisible()
  await expect(page.locator('body')).not.toContainText('nevyžaduje')
  await expect(page.locator('[data-qa-unknown]')).toHaveCount(1)
  await shot(page, 'qa-unknown-detail')

  // Finish Plánování without the technique: the warning is accepted explicitly, QA stays open.
  await page.getByRole('button', { name: 'Plán je hotový' }).click()
  await expect(page.getByRole('button', { name: 'Dokončit i tak' })).toBeVisible()
  await page.getByRole('button', { name: 'Dokončit i tak' }).click()
  await expect(page.locator('#now-title')).toHaveText('Ověření (QA)')
  const state = await seriesState(page, s.id)
  expect(state.step('Verification').status).toBe('Open')
  await s.ctx.close()
})
