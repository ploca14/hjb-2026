import { expect, test } from '@playwright/test'
import { budget, startTask } from './task-cost'
import { PASSWORD, shot } from './helpers'

// Operations lead (admin): log in and see the machine numbers for a day that has data (Provoz LU1–LU5).
// The app's today (11 Sep 2026) has no ARIA data; the page must open on the last day that has, and say so.
// BEFORE the fix the task cannot be done: the page opens on 11 Sep, every tab says „Bez dat“ and the lead has to
// change the date by hand (calendar, 7+ weeks back) to see any number.
// MEASURED (fresh DB, after): 4 clicks (2 field focus + login + nav link), 13 keys, 2 screens (/login → / → /dashboard), KLM 12.34 s.
// Budget = measured + 20 %: clicks 5, screens 3, KLM 14.8 s.
test('UX task: lead sees machine numbers for a day with data', async ({ page }) => {
  await page.goto('/login')
  const t = startTask(page, 'lead-sees-machine-day')
  await t.fill(page.locator('#userName'), 'admin')
  await t.fill(page.locator('#password'), PASSWORD)
  await t.click(page.getByRole('button', { name: 'Přihlásit se' }))
  await expect(page.getByText('Odhlásit se')).toBeVisible()
  await t.click(page.getByRole('link', { name: /^Provoz/ }))
  await expect(page.getByRole('heading', { name: 'Provoz LU1–LU5' })).toBeVisible()
  const tab = page.getByRole('tab', { name: /Ozařovaní pacienti/ })
  await expect(tab).not.toContainText(/Bez dat|Bez provozu/)
  await expect(tab).toContainText(/\d/)
  await expect(page.getByText(/data k /i).first()).toBeVisible()
  await shot(page, 'lead-sees-machine-day')
  budget(t.finish(), { maxClicks: 5, maxScreens: 3, maxKlmSeconds: 14.8 })
})
