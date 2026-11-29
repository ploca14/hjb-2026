import { expect, test } from '@playwright/test'
import { seriesState, setupPlanning } from './completion-flow'
import { shot } from './helpers'
import { budget, startTask } from './task-cost'

// fyzik finishes Plánování from Moje úkoly; the QA person is already planned, so the panel pre-fills them and says
// what happens next. Default path: Hotovo → Dokončit.
// BEFORE (#55 build, planned QA person pre-filled): Moje úkoly row → Hotovo → Potvrdit hotovo = 2 clicks, KLM 2.40 s.
// AFTER: 2 clicks, 1 screen, 1 mutation, KLM 2.40 s (unchanged: the panel adds the consequence line, not clicks).
// Budget = measured + 20 %: clicks 3 (rounded up), screens 1, KLM 2.88 s.
test('UX task: finish Plánování and hand it to the planned QA physicist', async ({ browser, request }) => {
  const s = await setupPlanning(browser, request, 'Uxplanovani')
  const page = s.page
  const t = startTask(page, 'complete-planning-handoff')
  await t.click(page.getByRole('row').filter({ hasText: s.shown }).getByRole('button', { name: /^Hotovo / }))
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('Dokončit Plánování')
  await expect(dialog.getByRole('combobox')).toHaveText(new RegExp(`^${s.fyzik.displayName}`))
  await expect(dialog).toContainText(`Po uložení: Ověření (QA) → ${s.fyzik.displayName}`)
  await shot(page, 'complete-planning-panel')
  await t.click(dialog.getByRole('button', { name: 'Dokončit', exact: true }))
  await expect(dialog).toBeHidden()
  const cost = t.finish()
  expect(cost.mutations).toBe(1)
  const state = await seriesState(page, s.id)
  expect(state.step('Planning').status).toBe('Done')
  expect(state.step('Verification').status).toBe('Open')
  expect(state.step('Verification').assigneeUserId).toBe(s.fyzik.id)
  budget(cost, { maxClicks: 3, maxScreens: 1, maxKlmSeconds: 2.88 })
  await s.ctx.close()
})
