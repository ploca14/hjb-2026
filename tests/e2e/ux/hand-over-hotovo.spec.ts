import { expect, test } from '@playwright/test'
import { lekarInfo, loginSetup, setupSeries, startTask } from './hand-over-flow'
import { budget } from './task-cost'

// „Hotovo“ from Moje úkoly (the most used path), nobody planned, two hand-overs in ONE browser.
// First: Hotovo, combobox, option, Potvrdit hotovo. Second: the doctor is already in the dialog ("last handed to").
// Before (= the first hand-over, nothing to pre-fill): 4 clicks, KLM 6.15 s. After (second): 2 clicks, KLM 2.40 s.
// Budget = measured + 20 %: clicks 3 (rounded up), screens 1, KLM 2.88 s.
test('UX task: Hotovo from Moje úkoly, second hand-over pre-fills the last doctor', async ({ page, request, browser }) => {
  const lekar = await lekarInfo(browser)
  await loginSetup(page, 'fyzik')
  const fyzik = ((await (await page.request.get('/api/auth/me')).json()) as { displayName: string }).displayName
  const first = await setupSeries(page, request, { lastName: 'Uxhotovoa', fyzik })
  const second = await setupSeries(page, request, { lastName: 'Uxhotovob', fyzik })
  const hotovo = async (shown: string, name: string, pick: boolean) => {
    const t = startTask(page, name)
    const row = page.getByRole('row').filter({ hasText: shown })
    await t.click(row.getByRole('button', { name: /^Hotovo / }))
    const dialog = page.getByRole('dialog')
    const select = dialog.getByRole('combobox')
    if (pick) {
      await expect(select).toHaveText(/^Bez předání/)
      await t.pick(select, lekar.displayName)
    } else await expect(select).toHaveText(new RegExp(`^${lekar.displayName}`))
    await t.click(dialog.getByRole('button', { name: 'Potvrdit hotovo' }))
    await expect(dialog).toBeHidden()
    return t.finish()
  }
  await hotovo(first, 'hotovo-first', true)
  budget(await hotovo(second, 'hotovo-second', false), { maxClicks: 3, maxScreens: 1, maxKlmSeconds: 2.88 })
})
