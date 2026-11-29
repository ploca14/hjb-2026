import { test } from '@playwright/test'
import { handOver, lekarInfo, loginSetup, setupSeries, startTask } from './hand-over-flow'
import { budget } from './task-cost'
import { shot } from './helpers'

// Hand-over, NOBODY planned for Konturace and no remembered hand-over (fresh browser): #51's original scenario.
// The form has nothing to pre-fill, so the person still picks the doctor: unchanged by the one-click work.
// BEFORE = AFTER: 5 clicks (row, done, combobox, option, Potvrdit), KLM 8.70 s.
// Budget = measured + 20 %: clicks 6, screens 2, KLM 10.4 s.
test('UX task: finish a step and hand it to lekar, nobody planned', async ({ page, request, browser }) => {
  const lekar = await lekarInfo(browser)
  await loginSetup(page, 'fyzik')
  const fyzik = ((await (await page.request.get('/api/auth/me')).json()) as { displayName: string }).displayName
  const shown = await setupSeries(page, request, { lastName: 'Uxbezplánu', fyzik })
  const t = startTask(page, 'hand-over-unplanned')
  await handOver(page, t, shown, lekar.displayName, true)
  await shot(page, 'hand-over-unplanned')
  budget(t.finish(), { maxClicks: 6, maxScreens: 2, maxKlmSeconds: 10.4 })
})
