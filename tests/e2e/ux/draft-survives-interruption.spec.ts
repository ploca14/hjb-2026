import { expect, test } from '@playwright/test'
import { setupKonturace } from './completion-flow'
import { shot } from './helpers'
import { budget, startTask } from './task-cost'

// lekar starts finishing Konturace (types a date, picks the planner), is interrupted, leaves to Moji pacienti (Esc,
// navigation) and comes back. Setup up to the interruption is free; the measured task is the return path: back to Moje
// konturace, Hotovo, and the panel has the input again, Dokončit.
// Measured: 3 clicks, 1 screen, KLM 4.95 s. Budget = measured + 20 %: clicks 4, screens 2 (rounded up), KLM 5.94 s (the spec allowed ≤ 6 / ≤ 2).
// The baseline test below deletes the draft before the return, which is what every interruption cost before this PR.
test('UX task: come back after an interruption and find the half-filled panel', async ({ browser, request }) => {
  const s = await setupKonturace(browser, request, 'Uxrozepsano')
  const page = s.page
  const row = page.getByRole('row').filter({ hasText: s.shown })
  // Free setup: start, type a date, pick the planner, be interrupted.
  await row.getByRole('button', { name: /^Hotovo / }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('group').first().locator('[role=spinbutton]').first().click()
  await page.keyboard.type('10')
  await dialog.getByRole('combobox').click()
  await page.getByRole('option', { name: s.fyzik.displayName, exact: true }).click()
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(row).toContainText('rozepsáno')
  await page.evaluate(() => document.querySelectorAll('*').forEach((e) => e.scrollLeft > 0 && (e.scrollLeft = 0))) // end-state PNG only
  await shot(page, 'draft-chip-row')
  await page.getByRole('link', { name: /^Moji pacienti/ }).click()
  await expect(page.getByRole('heading', { name: 'Moji pacienti', exact: true })).toBeVisible()

  const t = startTask(page, 'draft-survives-interruption')
  await t.click(page.getByRole('link', { name: /^Moje konturace/ }))
  await t.click(row.getByRole('button', { name: /^Hotovo / }))
  await expect(dialog).toContainText('Rozepsáno před')
  await expect(dialog.getByRole('combobox')).toHaveText(new RegExp(`^${s.fyzik.displayName}`))
  await expect(dialog.getByRole('spinbutton').first()).toHaveAttribute('aria-valuenow', '10') // the typed day is back
  await shot(page, 'draft-restored')
  await t.click(dialog.getByRole('button', { name: 'Dokončit', exact: true }))
  await expect(dialog).toBeHidden()
  const cost = t.finish()
  budget(cost, { maxClicks: 4, maxScreens: 2, maxKlmSeconds: 5.94 })
  await s.ctx.close()
})

test('draft is deleted by Zrušit and by completing; Esc keeps it (AC11, AC12) and the detail has one Upravit termíny (AC16)', async ({ browser, request }) => {
  const s = await setupKonturace(browser, request, 'Uxzrusit')
  const page = s.page
  const row = page.getByRole('row').filter({ hasText: s.shown })
  const open = async () => {
    await row.getByRole('button', { name: /^Hotovo / }).click()
    return page.getByRole('dialog')
  }
  let dialog = await open()
  await dialog.getByRole('combobox').click()
  await page.getByRole('option', { name: s.fyzik.displayName, exact: true }).click()
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  dialog = await open()
  await expect(dialog).toContainText('Rozepsáno před')
  await dialog.getByRole('button', { name: 'Zrušit' }).click()
  await expect(dialog).toBeHidden()
  await expect(row).not.toContainText('rozepsáno')
  dialog = await open()
  await expect(dialog).not.toContainText('Rozepsáno před')
  await expect(dialog.getByRole('combobox')).toHaveText(/^– vyberte –/)
  // Discard from the note.
  await dialog.getByRole('combobox').click()
  await page.getByRole('option', { name: s.fyzik.displayName, exact: true }).click()
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  dialog = await open()
  await dialog.getByRole('button', { name: 'Zahodit' }).click()
  await expect(dialog).not.toContainText('Rozepsáno před')
  await expect(dialog.getByRole('combobox')).toHaveText(/^– vyberte –/)
  // Completing deletes it.
  await dialog.getByRole('combobox').click()
  await page.getByRole('option', { name: s.fyzik.displayName, exact: true }).click()
  await dialog.getByRole('button', { name: 'Dokončit', exact: true }).click()
  await expect(dialog).toBeHidden()
  const left = await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('rtcf:draft:')))
  expect(left.filter((k) => k.includes(`:${s.id}:`))).toEqual([])
  await page.goto(`/series/${s.id}`)
  await expect(page.getByRole('button', { name: 'Upravit termíny' })).toHaveCount(1)
  await s.ctx.close()
})

// Baseline = how it was before drafts: the same return path, but the half-filled input is gone, so the planner and the
// date are entered again. Informational (no budget): it is what draft-survives-interruption saves.
test('baseline without a draft: the same return path re-enters planner and date', async ({ browser, request }) => {
  const s = await setupKonturace(browser, request, 'Uxbezdraftu')
  const page = s.page
  const row = page.getByRole('row').filter({ hasText: s.shown })
  await row.getByRole('button', { name: /^Hotovo / }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('combobox').click()
  await page.getByRole('option', { name: s.fyzik.displayName, exact: true }).click()
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await page.getByRole('link', { name: /^Moji pacienti/ }).click()
  await expect(page.getByRole('heading', { name: 'Moji pacienti', exact: true })).toBeVisible()
  await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('rtcf:draft:')).forEach((k) => localStorage.removeItem(k)))

  const t = startTask(page, 'draft-lost-baseline')
  await t.click(page.getByRole('link', { name: /^Moje konturace/ }))
  await t.click(row.getByRole('button', { name: /^Hotovo / }))
  await t.pick(dialog.getByRole('combobox'), s.fyzik.displayName)
  await t.click(dialog.getByRole('spinbutton').first())
  await t.press('1')
  await t.press('0')
  await t.click(dialog.getByRole('button', { name: 'Dokončit', exact: true }))
  await expect(dialog).toBeHidden()
  t.finish()
  await s.ctx.close()
})
