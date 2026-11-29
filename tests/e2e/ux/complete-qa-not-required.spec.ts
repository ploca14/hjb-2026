import { expect, test } from '@playwright/test'
import { seriesState, setupPlanning } from './completion-flow'
import { shot } from './helpers'
import { budget, startTask } from './task-cost'

const row = (page: import('@playwright/test').Page, shown: string) => page.getByRole('row').filter({ hasText: shown })

// AC8: the technique needs no QA (3DCRT). The task row's next step is R&V, the O cell is struck through with the
// reason, and no row says „Ověření (QA)“. Then Plánování is finished in two clicks.
test('QA not required: list skips QA, O is not applicable, Plánování completes in two clicks', async ({ browser, request }) => {
  const s = await setupPlanning(browser, request, 'Uxbezqa', { techniqueId: 1, plannedSteps: ['RecordAndVerify'] })
  const page = s.page
  const r = row(page, s.shown)
  await expect(r).toContainText('Zadání do R&V')
  await expect(r).not.toContainText('Ověření (QA)')
  await expect(r.locator('[aria-label^="O:"]')).toHaveAttribute('aria-label', /Technika 3DCRT QA nevyžaduje/)
  await shot(page, 'qa-not-required-row')
  const t = startTask(page, 'complete-qa-not-required')
  await t.click(r.getByRole('button', { name: /^Hotovo / }))
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText(`Po uložení: QA se přeskočí, technika 3DCRT ho nevyžaduje → Zadání do R&V (OVS) → ${s.fyzik.displayName}`)
  await t.click(dialog.getByRole('button', { name: 'Dokončit', exact: true }))
  await expect(dialog).toBeHidden()
  const cost = t.finish()
  const state = await seriesState(page, s.id)
  expect(state.step('Verification').status).toBe('NotApplicable')
  expect(state.step('RecordAndVerify').status).toBe('Open')
  expect(state.step('RecordAndVerify').assigneeUserId).toBe(s.fyzik.id)
  // Measured: 2 clicks, 1 screen, 1 mutation, KLM 2.40 s. Budget = measured + 20 %: 3 / 1 / 2.88 s.
  budget(cost, { maxClicks: 3, maxScreens: 1, maxKlmSeconds: 2.88 })
  await s.ctx.close()
})

// AC7: the course has no technique. The panel asks for it, warns when it is skipped („Dokončit i tak“), and picking one
// makes the consequence line say what happens to QA; the server then marks QA not applicable.
test('QA decided in the panel: missing technique warns, picking 3DCRT skips QA', async ({ browser, request }) => {
  const s = await setupPlanning(browser, request, 'Uxtechpanel', { techniqueId: null, plannedSteps: ['Verification', 'RecordAndVerify'] })
  const page = s.page
  const t = startTask(page, 'complete-qa-technique-in-panel')
  await t.click(row(page, s.shown).getByRole('button', { name: /^Hotovo / }))
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('Vyberte techniku kurzu C1.1 – podle ní se pozná, zda je potřeba QA')
  await expect(dialog.getByRole('status'), 'a neutral question, not a warning').toHaveCount(0)
  await expect(dialog.getByRole('button', { name: 'Dokončit i tak' })).toBeEnabled()
  await shot(page, 'qa-technique-missing')
  await t.click(dialog.getByRole('combobox').first())
  await t.click(page.getByRole('option', { name: /^3DCRT/ }), { decision: true })
  await expect(dialog).not.toContainText('Vyberte techniku kurzu')
  await expect(dialog).toContainText('QA se přeskočí, technika 3DCRT ho nevyžaduje → Zadání do R&V (OVS)')
  await shot(page, 'qa-technique-picked')
  await t.click(dialog.getByRole('button', { name: 'Dokončit', exact: true }))
  await expect(dialog).toBeHidden()
  const cost = t.finish()
  const state = await seriesState(page, s.id)
  expect(state.step('Verification').status).toBe('NotApplicable')
  expect(state.step('RecordAndVerify').status).toBe('Open')
  // Measured: 4 clicks (Hotovo, technique ×2, Dokončit), 2 mutations (course PUT + complete), KLM 6.15 s. Budget = measured + 20 %: 5 / 1 / 7.38 s.
  budget(cost, { maxClicks: 5, maxScreens: 1, maxKlmSeconds: 7.38 })
  await s.ctx.close()
})

// QA finding (final): the first Hotovo of a physicist, no technique, series starting soon, nobody planned. One calm
// question block with the picker inline, at most ONE warning (the owner), and a disabled button with its reason beside it.
test('missing technique + start soon: one question block, one warning, the disabled button explains itself', async ({ browser, request }) => {
  const s = await setupPlanning(browser, request, 'Uxklidne', { techniqueId: null, plannedSteps: [], startDate: '2026-09-14' })
  const page = s.page
  await page.getByRole('row').filter({ hasText: s.shown }).getByRole('button', { name: /^Hotovo / }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('Vyberte techniku kurzu C1.1 – podle ní se pozná, zda je potřeba QA')
  await expect(dialog.getByRole('combobox').first()).toBeVisible()
  const alerts = dialog.locator('p[role=status]')
  await expect(alerts, 'exactly one warning box').toHaveCount(1)
  await expect(alerts).toContainText('zatím nemá řešitele')
  await expect(alerts).not.toContainText('technik')
  const primary = dialog.getByRole('button', { name: 'Dokončit i tak' })
  await expect(primary).toBeDisabled()
  await expect(dialog).toContainText('Vyberte, komu předat Ověření (QA), nebo „Nikomu“.')
  await shot(page, 'qa-technique-calm')
  await dialog.getByRole('combobox').nth(1).click()
  await page.getByRole('option', { name: 'Nikomu (vyřeším později)' }).click()
  await expect(dialog).not.toContainText('Vyberte, komu předat')
  await s.ctx.close()
})
