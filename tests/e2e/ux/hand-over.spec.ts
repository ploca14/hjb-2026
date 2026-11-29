import { expect, test } from '@playwright/test'
import { budget, startTask } from './task-cost'
import { API_KEY, assignee, loginSetup, nowCard, pickSetup, shot } from './helpers'

// Hand-over: from Moje úkoly, open my series, finish „Stažení dat“ and hand Contouring to `lekar`.
// Setup (free, untracked): CT intake → confirm in Import → assign the step to me.
// BEFORE (assignee picked by hand): 5 clicks (row, done, assignee combobox, option, Potvrdit), KLM 8.70 s.
// AFTER (next assignee pre-filled: the person already planned for the next step, else the one I last handed this
// step to, else the only candidate; setup plans `lekar` for Konturace):
//   3 clicks (row, done, Potvrdit), 0 keys, 1 screen, 1 mutation, KLM 4.95 s (fresh DB).
// Budget = measured + 20 %: clicks 4, screens 2, KLM 5.94 s.
const birthNumber = '9' + String(Date.now()).slice(-9)
const shown = `${birthNumber.slice(0, 6)}/${birthNumber.slice(6)}`
const lastName = 'Uxtestová'

test('UX task: finish a step and hand it to lekar', async ({ page, request, browser }) => {
  const lekarCtx = await browser.newContext({ baseURL: test.info().project.use.baseURL })
  await lekarCtx.request.post('/api/auth/login', { data: { userName: 'lekar', password: 'Demo123!' } })
  const lekar = ((await (await lekarCtx.request.get('/api/auth/me')).json()) as { displayName: string }).displayName
  const lekarCtx2 = lekarCtx

  await loginSetup(page, 'fyzik')
  const fyzik = ((await (await page.request.get('/api/auth/me')).json()) as { displayName: string }).displayName
  const intake = await request.post('/api/v1/ct-simulations', {
    headers: { 'X-Api-Key': API_KEY },
    data: { patientId: birthNumber, lastName, firstName: 'Eva', courseId: 'C1.1', ctSimDate: '2026-09-10' },
  })
  expect(intake.status()).toBe(202)
  await page.getByRole('link', { name: 'Import', exact: true }).click()
  await page
    .getByRole('row')
    .filter({ hasText: shown })
    .getByRole('checkbox', { name: `Vybrat ${lastName}` })
    .check()
  await page.getByRole('button', { name: 'Potvrdit vybrané' }).click()
  await expect(page.getByText(/Hotovo: potvrzeno 1/).first()).toBeVisible()
  await page.getByRole('button', { name: 'Potvrzené', exact: true }).click()
  await page.getByRole('row').filter({ hasText: shown }).getByRole('link', { name: 'otevřít sérii →' }).click()
  await expect(page).toHaveURL(/\/series\/\d+/)
  await pickSetup(page, assignee(page, 'Stažení dat'), fyzik)
  // The next step already has its planned person (Řešitel set ahead); finishing then hands over to exactly them.
  const lekarId = ((await (await lekarCtx2.request.get('/api/auth/me')).json()) as { id: number }).id
  const seriesId = page.url().match(/\/series\/(\d+)/)![1]
  const detail = (await (await page.request.get(`/api/series/${seriesId}`)).json()) as { steps: { id: number; displayName: string; status: string }[] }
  const contouring = detail.steps.find((x) => x.displayName === 'Konturace')!
  expect((await page.request.post(`/api/steps/${contouring.id}/assign`, { data: { assigneeUserId: lekarId, reason: null } })).ok()).toBe(true)
  await page.getByRole('link', { name: /^Moje úkoly/ }).click()
  await expect(page.getByRole('heading', { name: 'Moje úkoly' })).toBeVisible()
  await lekarCtx.close()
  const row = page.getByRole('row').filter({ hasText: shown })
  await expect(row).toBeVisible()

  // --- measured task ---
  const t = startTask(page, 'hand-over-step')
  await t.click(row)
  await expect(page).toHaveURL(/\/series\/\d+/)
  await t.click(nowCard(page).getByRole('button', { name: 'Data jsou stažená' }))
  const form = page.locator('form', { hasText: 'Dokončit „Stažení dat“' })
  // The next assignee is pre-filled with the planned person; the person sees the name and could change it.
  await expect(form.getByRole('combobox')).toHaveText(new RegExp(`^${lekar}`))
  await t.click(form.getByRole('button', { name: 'Potvrdit' }))
  await expect(form).toBeHidden()
  await expect(nowCard(page).getByRole('heading', { level: 2 })).toHaveText('Konturace')
  await shot(page, 'hand-over')
  budget(t.finish(), { maxClicks: 4, maxScreens: 2, maxKlmSeconds: 5.94 })
})
