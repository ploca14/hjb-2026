import { expect, type Locator, type Page } from '@playwright/test'

export const PASSWORD = 'Demo123!'
export const API_KEY = process.env.INTAKE_API_KEY ?? 'demo-ct-key'

/** Untracked login for setup; measured logins go through the Task in the spec. */
export async function loginSetup(page: Page, user: string) {
  await page.goto('/login')
  await page.locator('#userName').fill(user)
  await page.locator('#password').fill(PASSWORD)
  await page.getByRole('button', { name: 'Přihlásit se' }).click()
  await expect(page.getByText('Odhlásit se')).toBeVisible()
}

export function nowCard(page: Page) {
  return page.getByRole('region').filter({ hasText: 'Teď na řadě' })
}

export function assignee(page: Page, label: string) {
  return nowCard(page).getByRole('button', { name: new RegExp(`^Řešitel kroku ${label}:`) })
}

export async function pickSetup(page: Page, trigger: Locator, option: string) {
  await trigger.click()
  await page.getByRole('option', { name: option, exact: true }).click()
  await expect(trigger).toContainText(option)
}

/** Saves the end state of a task as a PNG when UX_SHOTS=<dir> is set (used for PR evidence); otherwise a no-op. */
export async function shot(page: Page, name: string) {
  if (!process.env.UX_SHOTS) return
  await page.waitForTimeout(400) // dialogs and toasts finish their transition
  await page.screenshot({ path: `${process.env.UX_SHOTS}/${name}.png` })
}

/** A patient from the current seed whose surname is unique among active series, so a surname search finds exactly one. */
export async function pickUniquePatient(page: Page) {
  const r = await page.request.get('/api/series?pageSize=200')
  expect(r.ok()).toBeTruthy()
  const items = ((await r.json()).items ?? []) as { birthNumber: string; lastName: string }[]
  const counts = new Map<string, number>()
  for (const s of items) counts.set(s.lastName, (counts.get(s.lastName) ?? 0) + 1)
  const hit = items.find((s) => counts.get(s.lastName) === 1)
  expect(hit, 'seed has a patient with a unique surname').toBeTruthy()
  const bn = hit!.birthNumber
  return { lastName: hit!.lastName, shownBirthNumber: `${bn.slice(0, 6)}/${bn.slice(6)}` }
}
// Run (pins the app's "today" so lateness is stable; the specs also work without it):
//   App__Today=2026-09-11 dotnet run --no-launch-profile --project src/RtCareFlow.App   (see docs/DEPLOYMENT.md)
//   cd tests/e2e && APP_URL=http://localhost:5150 npm run ux
