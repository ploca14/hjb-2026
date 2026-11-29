import { expect, test } from '@playwright/test'
import { budget, startTask } from './task-cost'
import { loginSetup, pickUniquePatient, shot } from './helpers'

// Find a series by patient surname and open its detail (starts on the Přehled sérií).
// The surname comes from /api/series at run time, so a changed seed does not break it.
// MEASURED (fresh DB, seed 2026-11): 2 clicks (search field focus + row), 5 keys (surname length varies with the seed: ~0.28 s per letter), 1 screen, KLM 5.95 s.
// Budget keeps the earlier 8.8 s (measured 7.35 s with a 10-letter surname + 20 %), so a longer surname does not trip it.
test('UX task: find a series by surname and open its detail', async ({ page }) => {
  await loginSetup(page, 'fyzik')
  await page.goto('/') // fyzik lands on Moje úkoly after login; this task starts on the overview
  await expect(page.getByRole('heading', { name: 'Přehled sérií' })).toBeVisible()
  const { lastName, shownBirthNumber } = await pickUniquePatient(page) // looked up from the API, not hard-coded
  const t = startTask(page, 'find-series-by-surname')
  await t.fill(page.getByLabel('Hledat'), lastName)
  const row = page.getByRole('row').filter({ hasText: shownBirthNumber })
  await expect(row).toHaveCount(1)
  await t.click(row)
  await expect(page).toHaveURL(/\/series\/\d+/)
  await expect(nowCardHeading(page)).toBeVisible()
  await shot(page, 'find-series')
  budget(t.finish(), { maxClicks: 3, maxScreens: 2, maxKlmSeconds: 8.8 })
})

const nowCardHeading = (page: import('@playwright/test').Page) => page.getByText('Teď na řadě').first()
