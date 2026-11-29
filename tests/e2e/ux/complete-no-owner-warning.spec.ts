import { expect, test } from '@playwright/test'
import { seriesState, setupKonturace } from './completion-flow'
import { shot } from './helpers'
import { budget, startTask } from './task-cost'

// Nobody can be pre-filled and the series starts on Monday: the panel warns, the primary button stays disabled until
// the person picks someone or „Nikomu“, and then names what it does („Dokončit bez řešitele“).
// BEFORE: the dialog silently preselected „Bez předání“ (one click leaves Plánování with nobody, start in 1 working day).
// AFTER: open, combobox, „Nikomu“, confirm = 4 clicks, 1 screen, 2 mutations (complete + date), KLM 6.15 s.
// Budget = measured + 20 %: clicks 5 (rounded up), screens 1, KLM 7.38 s.
test('UX task: finish Konturace with nobody to plan, start is near: warning, explicit choice', async ({ browser, request }) => {
  const s = await setupKonturace(browser, request, 'Uxnikdo', { startDate: '2026-09-14' })
  const page = s.page
  const t = startTask(page, 'complete-no-owner-warning')
  await t.click(page.getByRole('row').filter({ hasText: s.shown }).getByRole('button', { name: /^Hotovo / }))
  const dialog = page.getByRole('dialog')
  const primary = dialog.getByRole('button', { name: 'Dokončit', exact: true })
  await expect(dialog.getByRole('status')).toContainText('Plánování zatím nemá řešitele')
  await expect(dialog.getByRole('status')).toContainText('Zahájení za 3 dny')
  await expect(primary).toBeDisabled()
  await shot(page, 'complete-no-owner-warning')
  await t.pick(dialog.getByRole('combobox'), 'Nikomu (vyřeším později)')
  const ack = dialog.getByRole('button', { name: 'Dokončit bez řešitele' })
  await expect(ack).toBeEnabled()
  await t.click(ack)
  await expect(dialog).toBeHidden()
  await expect(page.locator('[data-slot=toast-description]', { hasText: 'Plánování nemá řešitele' })).toBeVisible()
  const cost = t.finish()
  await shot(page, 'complete-no-owner-done')
  const state = await seriesState(page, s.id)
  expect(state.step('Contouring').status).toBe('Done')
  expect(state.step('Planning').assigneeUserId).toBeNull()
  budget(cost, { maxClicks: 5, maxScreens: 1, maxKlmSeconds: 7.38 })
  await s.ctx.close()
})
