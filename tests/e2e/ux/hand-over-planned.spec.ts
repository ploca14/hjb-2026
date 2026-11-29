import { test } from '@playwright/test'
import { handOver, lekarInfo, loginSetup, setupSeries, startTask } from './hand-over-flow'
import { budget } from './task-cost'
import { shot } from './helpers'

// Hand-over, doctor ALREADY PLANNED for Konturace (Řešitel set ahead through the API in the free setup).
// BEFORE (#51 head, picker always asks): 5 clicks, KLM 8.70 s (measured on the old build with this setup).
// AFTER (form pre-filled with the planned doctor): 3 clicks (row, done, Dokončit), KLM 4.95 s.
// Budget = measured + 20 %: clicks 4, screens 2, KLM 5.94 s.
test('UX task: finish a step and hand it to the planned doctor', async ({ page, request, browser }) => {
  const lekar = await lekarInfo(browser)
  await loginSetup(page, 'fyzik')
  const fyzik = ((await (await page.request.get('/api/auth/me')).json()) as { displayName: string }).displayName
  const shown = await setupSeries(page, request, { lastName: 'Uxplánová', plannedDoctorId: lekar.id, fyzik })
  const t = startTask(page, 'hand-over-planned')
  await handOver(page, t, shown, lekar.displayName, false)
  await shot(page, 'hand-over-planned')
  budget(t.finish(), { maxClicks: 4, maxScreens: 2, maxKlmSeconds: 5.94 })
})
