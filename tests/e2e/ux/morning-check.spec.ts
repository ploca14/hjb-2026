import { expect, test } from '@playwright/test'
import { budget, startTask } from './task-cost'
import { PASSWORD, shot } from './helpers'

// Physicist morning check: log in as `fyzik` and see my open and overdue steps (Moje úkoly); login lands there directly.
// BEFORE (landing on Přehled sérií, then the nav link): 4 clicks, 13 keys, 2 screens, KLM 12.34 s.
// AFTER (role landing, fresh DB): 3 clicks (2 field focus + login), 13 keys, 1 screen, KLM 9.79 s.
// Budget = measured + 20 %, whole numbers rounded up: clicks 4, screens 2, KLM 11.75 s.
test('UX task: physicist morning check', async ({ page }) => {
  await page.goto('/login')
  const t = startTask(page, 'morning-check')
  await t.fill(page.locator('#userName'), 'fyzik')
  await t.fill(page.locator('#password'), PASSWORD)
  await t.click(page.getByRole('button', { name: 'Přihlásit se' }))
  await expect(page.getByText('Odhlásit se')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Moje úkoly' })).toBeVisible()
  await expect(page.getByText(/otevřených kroků přiřazených vám/)).toBeVisible()
  await shot(page, 'morning-check')
  budget(t.finish(), { maxClicks: 4, maxScreens: 2, maxKlmSeconds: 11.75 })
})
