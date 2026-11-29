import { expect, test } from '@playwright/test'
import { budget, startTask } from './task-cost'
import { PASSWORD, shot } from './helpers'

// Physicist morning check: log in as `fyzik` and reach the list of my open and overdue steps (Moje úkoly).
// Measured: see MEASURED below; budget = measured + 20 %.
// MEASURED (fresh DB): 4 clicks (2 field focus + login + nav link), 13 keys, 2 screens (/login → / → /my/tasks), KLM 12.34 s.
// Budget = measured + 20 %: clicks 5, screens 3, KLM 14.8 s.
test('UX task: physicist morning check', async ({ page }) => {
  await page.goto('/login')
  const t = startTask(page, 'morning-check')
  await t.fill(page.locator('#userName'), 'fyzik')
  await t.fill(page.locator('#password'), PASSWORD)
  await t.click(page.getByRole('button', { name: 'Přihlásit se' }))
  await expect(page.getByText('Odhlásit se')).toBeVisible()
  await t.click(page.getByRole('link', { name: /^Moje úkoly/ }))
  await expect(page.getByRole('heading', { name: 'Moje úkoly' })).toBeVisible()
  await expect(page.getByText(/otevřených kroků přiřazených vám/)).toBeVisible()
  await shot(page, 'morning-check')
  budget(t.finish(), { maxClicks: 5, maxScreens: 3, maxKlmSeconds: 14.8 })
})
