import { expect, test } from '@playwright/test'
import { budget, startTask } from './task-cost'
import { loginSetup, shot } from './helpers'

// Find a series by patient surname and open its detail (starts on the Přehled sérií).
// MEASURED (fresh DB): 2 clicks (search field focus + row), 10 keys, 1 screen, KLM 7.35 s.
// Budget = measured + 20 %: clicks 3, screens 2, KLM 8.8 s.
test('UX task: find a series by surname and open its detail', async ({ page }) => {
  await loginSetup(page, 'fyzik')
  await page.goto('/') // fyzik lands on Moje úkoly after login; this task starts on the overview
  await expect(page.getByRole('heading', { name: 'Přehled sérií' })).toBeVisible()
  const t = startTask(page, 'find-series-by-surname')
  await t.fill(page.getByLabel('Hledat'), 'Bondarenko')
  const row = page.getByRole('row').filter({ hasText: 'Bondarenko' })
  await expect(row).toHaveCount(1)
  await t.click(row)
  await expect(page).toHaveURL(/\/series\/\d+/)
  await expect(nowCardHeading(page)).toBeVisible()
  await shot(page, 'find-series')
  budget(t.finish(), { maxClicks: 3, maxScreens: 2, maxKlmSeconds: 8.8 })
})

const nowCardHeading = (page: import('@playwright/test').Page) => page.getByText('Teď na řadě').first()
