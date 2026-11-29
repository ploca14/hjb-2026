import { expect, test } from '@playwright/test'
import { budget, startTask } from './task-cost'
import { PASSWORD, shot } from './helpers'

// Physicist finds what must go into R&V today: log in as `fyzik`, open Moje úkoly and read the „Do R&V dnes a zítra“
// tile (its count is on screen without a click); one click on the tile lists those series.
// MEASURED (fresh DB): 5 clicks (2 field focus + login + nav link + tile), 13 keys, 2 screens, KLM 13.54 s. The count is
// already visible before the tile click. Budget = measured + 20 %: clicks 6, screens 3, KLM 16.3 s.
test('UX task: physicist finds what must go into R&V today', async ({ page }) => {
  await page.goto('/login')
  const t = startTask(page, 'rv-due-today')
  await t.fill(page.locator('#userName'), 'fyzik')
  await t.fill(page.locator('#password'), PASSWORD)
  await t.click(page.getByRole('button', { name: 'Přihlásit se' }))
  await expect(page.getByText('Odhlásit se')).toBeVisible()
  await t.click(page.getByRole('link', { name: /^Moje úkoly/ }))
  await expect(page.getByRole('heading', { name: 'Moje úkoly' })).toBeVisible()
  const tile = page.getByRole('button', { name: /Do R&V dnes a zítra/ })
  await expect(tile).toBeVisible()
  await t.click(tile)
  await expect(page.getByText(/^R&V (dnes|zítra|po termínu)$/).first()).toBeVisible()
  await shot(page, 'rv-due-today')
  budget(t.finish(), { maxClicks: 6, maxScreens: 3, maxKlmSeconds: 16.3 })
})
