import { expect, test } from '@playwright/test'
import { detailOf, seriesState, setupPlanning } from './completion-flow'
import { shot } from './helpers'

// Review M2 of #61: two QA courses, C1.2 held by another physicist. Finishing my C1.1 must not offer (or claim) a
// hand-over of R&V: R&V only opens after C1.2, so nothing could be assigned.
test('QA: another person holds the other course → no hand-over offered, none claimed', async ({ browser, request }) => {
  const s = await setupPlanning(browser, request, 'Uxdruhydrzitel', { techniqueId: 2, plannedSteps: [] })
  const page = s.page
  // Another physicist from the lookups, whoever the seed has (not a hard-coded name).
  const colleague = ((await (await page.request.get('/api/lookups')).json()) as { users: { id: number; displayName: string; roleName: string }[] }).users.find(
    (u) => u.roleName === 'MedicalPhysicist' && u.id !== s.fyzik.id,
  )!
  const add = await page.request.post(`/api/series/${s.id}/courses`, { data: { number: null, siteId: null, techniqueId: 2, machineId: null, note: null } })
  expect(add.ok(), await add.text()).toBe(true)
  const planning = (await detailOf(page, s.id)).steps.find((x) => x.step === 'Planning')!
  expect((await page.request.post(`/api/steps/${planning.id}/complete`, { data: { nextAssigneeUserId: null, reason: null } })).ok()).toBe(true)
  const qa = (await detailOf(page, s.id)).steps.filter((x) => x.step === 'Verification').sort((a, b) => (a.courseCode ?? '').localeCompare(b.courseCode ?? ''))
  expect(qa).toHaveLength(2)
  await page.request.post(`/api/steps/${qa[0]!.id}/assign`, { data: { assigneeUserId: s.fyzik.id, reason: null } })
  await page.request.post(`/api/steps/${qa[1]!.id}/assign`, { data: { assigneeUserId: colleague.id, reason: null } })
  await page.goto('/my/tasks')
  await page.getByRole('row').filter({ hasText: s.shown }).getByRole('button', { name: /^Hotovo / }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('Dokončit Ověření (QA) · kurz C1.1')
  await expect(dialog).toContainText(`se otevře po ověření: C1.2 (${colleague.displayName})`)
  await expect(dialog.getByRole('combobox')).toHaveCount(0)
  await shot(page, 'qa-other-holder')
  await dialog.getByRole('button', { name: 'Dokončit', exact: true }).click()
  await expect(dialog).toBeHidden()
  const toast = page.locator('[data-slot=toast-description]').last()
  await expect(toast).toContainText('Čeká se na další kurzy')
  await expect(toast).not.toContainText('R&V')
  const state = await seriesState(page, s.id)
  expect(state.step('RecordAndVerify').status).toBe('Pending')
  await s.ctx.close()
})
