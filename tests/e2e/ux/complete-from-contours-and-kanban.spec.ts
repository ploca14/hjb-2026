import { expect, test } from '@playwright/test'
import { detailOf, seriesState, setupKonturace } from './completion-flow'
import { shot } from './helpers'

// Review M3 of #61: „Schválit kontury“ and a kanban drop used to call `complete` directly (no date, nobody for Plánování).
// Both now open the completion panel.
test('Schválit kontury opens the completion panel: date and planner are asked, Konturace done with the date', async ({ browser, request }) => {
  const s = await setupKonturace(browser, request, 'Uxkontury', { plannedPlanner: true })
  const page = s.page
  // The contour demo data blocks approval for every fifth course id (`id % 5 === 3`): use a course that is approvable.
  let course = (await detailOf(page, s.id)).courses[0]!.id
  if (course % 5 === 3) {
    const add = await page.request.post(`/api/series/${s.id}/courses`, { data: { number: null, siteId: null, techniqueId: null, machineId: null, note: null } })
    expect(add.ok(), await add.text()).toBe(true)
    course = (await detailOf(page, s.id)).courses.map((c) => c.id).sort((a, b) => b - a)[0]!
  }
  await page.goto(`/series/${s.id}?kontury=${course}`)
  await page.getByRole('button', { name: 'Schválit kontury' }).click()
  const dialog = page.getByRole('dialog', { name: /Dokončit Konturace/ })
  await expect(dialog).toContainText('Zakresleno dne')
  await expect(dialog.getByRole('combobox')).toHaveText(new RegExp(`^${s.fyzik.displayName}`))
  expect((await seriesState(page, s.id)).step('Contouring').status, 'opening the panel saves nothing').toBe('Open')
  await shot(page, 'contours-approve-panel')
  await dialog.getByRole('button', { name: 'Dokončit', exact: true }).click()
  await expect(dialog).toBeHidden()
  const state = await seriesState(page, s.id)
  expect(state.step('Contouring').status).toBe('Done')
  expect(state.contouringDate).toBe('2026-09-11')
  expect(state.step('Planning').assigneeUserId).toBe(s.fyzik.id)
  await s.ctx.close()
})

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
