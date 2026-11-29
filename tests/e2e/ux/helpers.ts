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
  if (process.env.UX_SHOTS) await page.screenshot({ path: `${process.env.UX_SHOTS}/${name}.png` })
}
