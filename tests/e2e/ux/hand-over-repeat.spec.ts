import { test } from '@playwright/test'
import { handOver, lekarInfo, loginSetup, setupSeries, startTask } from './hand-over-flow'
import { budget } from './task-cost'

// Two hand-overs in ONE browser, nobody planned either time. The first picks the doctor by hand; the second finds him
// already in the form ("last handed to this step type", remembered per user in the browser).
// First: 5 clicks, KLM 8.70 s (as unplanned). Second: 3 clicks, KLM 4.95 s. Budget of the second = measured + 20 %.
test('UX task: second hand-over of the same step type pre-fills the last doctor', async ({ page, request, browser }) => {
  const lekar = await lekarInfo(browser)
  await loginSetup(page, 'fyzik')
  const fyzik = ((await (await page.request.get('/api/auth/me')).json()) as { displayName: string }).displayName
  const first = await setupSeries(page, request, { lastName: 'Uxprvní', fyzik })
  const second = await setupSeries(page, request, { lastName: 'Uxdruhá', fyzik })
  const t1 = startTask(page, 'hand-over-repeat-first')
  await handOver(page, t1, first, lekar.displayName, true)
  t1.finish()
  await page.getByRole('link', { name: /^Moje úkoly/ }).click()
  const t2 = startTask(page, 'hand-over-repeat-second')
  await handOver(page, t2, second, lekar.displayName, false)
  budget(t2.finish(), { maxClicks: 4, maxScreens: 2, maxKlmSeconds: 5.94 })
})
