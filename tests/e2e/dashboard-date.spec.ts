import { expect, test } from '@playwright/test'

test('the LU dashboard opens on the local calendar day and Dnes returns to it', async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 11, 6, 12))
  const login = await page.request.post('/api/auth/login', { data: { userName: 'fyzik', password: 'Demo123!' } })
  expect(login.ok()).toBeTruthy()
  await page.goto('/dashboard')

  const selected = page.getByRole('button', { name: /^Vybraný den/ })
  const today = page.getByRole('button', { name: 'Dnes', exact: true })
  await expect(selected).toContainText('ne 6. 12. 2026')
  await expect(today).toBeDisabled()
  await expect(page.locator('[role=columnheader][aria-current=date]')).toContainText('ne 6. 12.')

  await page.getByRole('button', { name: 'Předchozí pracovní den' }).click()
  await expect(selected).toContainText('pá 4. 12. 2026')
  await expect(page).toHaveURL(/den=2026-12-04/)
  await today.click()
  await expect(selected).toContainText('ne 6. 12. 2026')
  await expect(page).toHaveURL(/\/dashboard$/)
})
