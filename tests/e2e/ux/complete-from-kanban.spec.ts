import { expect, test } from '@playwright/test'
import { seriesState, setupKonturace } from './completion-flow'
import { shot } from './helpers'

// Review M3 of #61: a kanban drop used to call `complete` directly (no date, nobody for Plánování). It now opens the
// completion panel. (The Kontury drawer and its „Schválit kontury“ were removed from main in #47.)
test('kanban: a card dropped on the next column opens the completion panel; closing it refuses the move', async ({ browser, request }) => {
  const s = await setupKonturace(browser, request, 'Uxnastenka', { plannedPlanner: true })
  const page = s.page
  await page.goto('/?v=kanban')
  const card = page.locator(`[data-kanban-card="${s.id}"]`)
  await card.scrollIntoViewIfNeeded()
  await expect(card).toBeVisible()
  await card.dragTo(page.getByRole('listbox', { name: 'Plánování' }), { steps: 12 })
  const dialog = page.getByRole('dialog', { name: /Dokončit Konturace/ })
  await expect(dialog).toBeVisible()
  expect((await seriesState(page, s.id)).step('Contouring').status).toBe('Open')
  await shot(page, 'kanban-drop-panel')
  await dialog.getByRole('button', { name: 'Zrušit' }).click()
  await expect(dialog).toBeHidden()
  expect((await seriesState(page, s.id)).step('Contouring').status, 'closing refuses the move').toBe('Open')
  // Dropping again and confirming completes it with the date and the planner, like everywhere else.
  await card.dragTo(page.getByRole('listbox', { name: 'Plánování' }), { steps: 12 })
  await expect(dialog).toBeVisible()
  await dialog.getByRole('button', { name: 'Dokončit', exact: true }).click()
  await expect(dialog).toBeHidden()
  const state = await seriesState(page, s.id)
  expect(state.step('Contouring').status).toBe('Done')
  expect(state.contouringDate).toBe('2026-09-11')
  expect(state.step('Planning').assigneeUserId).toBe(s.fyzik.id)
  await s.ctx.close()
})
