import { expect, test } from '@playwright/test'
import { APP_TODAY, seriesState, setupKonturace } from './completion-flow'
import { shot } from './helpers'
import { budget, startTask } from './task-cost'

// lekar finishes Konturace from Moje konturace: the panel asks for Zakresleno dne (today) and Dál plánuje (planned
// physicist), both pre-filled, so the default path is Hotovo → Dokončit.
// BEFORE (measured on the #55 build, Hotovo dialog + Moji pacienti → detail → Upravit termíny → calendar → Uložit):
//   10 clicks, 2 screens, 2 mutations, KLM 17.40 s. The dialog never asked for the date.
// AFTER: 2 clicks, 1 screen, 2 mutations (complete + date PUT), KLM 2.40 s.
// Budget = measured + 20 %: clicks 3 (rounded up), screens 1, KLM 2.88 s.
test('UX task: finish Konturace with the Zakreslení date and the planner in one dialog', async ({ browser, request }) => {
  const s = await setupKonturace(browser, request, 'Uxdatum', { plannedPlanner: true })
  const page = s.page
  const t = startTask(page, 'complete-contouring-with-date')
  await t.click(page.getByRole('row').filter({ hasText: s.shown }).getByRole('button', { name: /^Hotovo / }))
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('combobox')).toHaveText(new RegExp(`^${s.fyzik.displayName}`))
  await expect(dialog).toContainText(`Po uložení: Plánování → ${s.fyzik.displayName}`)
  await shot(page, 'complete-contouring-panel')
  await t.click(dialog.getByRole('button', { name: 'Dokončit', exact: true }))
  await expect(dialog).toBeHidden()
  const cost = t.finish()
  expect(cost.mutations, 'complete + date').toBe(2)
  await shot(page, 'complete-contouring-done')

  const state = await seriesState(page, s.id)
  expect(state.contouringDate).toBe(APP_TODAY)
  expect(state.step('Contouring').status).toBe('Done')
  expect(state.step('Planning').status).toBe('Open')
  expect(state.step('Planning').assigneeUserId).toBe(s.fyzik.id)
  budget(cost, { maxClicks: 3, maxScreens: 1, maxKlmSeconds: 2.88 })
  await s.ctx.close()
})
