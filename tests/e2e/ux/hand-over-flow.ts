import { expect, type Browser, type Page, type APIRequestContext, test } from '@playwright/test'
import { API_KEY, assignee, loginSetup, nowCard, pickSetup } from './helpers'
import { type Task, startTask } from './task-cost'

// Shared by hand-over-*.spec.ts: from Moje úkoly, open my series, finish „Stažení dat“ and hand Konturace to `lekar`.

let counter = 0
const nextBirthNumber = () => '9' + String(Date.now() + counter++).slice(-9)

export async function lekarInfo(browser: Browser) {
  const ctx = await browser.newContext({ baseURL: test.info().project.use.baseURL })
  await ctx.request.post('/api/auth/login', { data: { userName: 'lekar', password: 'Demo123!' } })
  const me = (await (await ctx.request.get('/api/auth/me')).json()) as { id: number; displayName: string }
  await ctx.close()
  return me
}

/** Setup (free, untracked): CT intake → confirm in Import → „Stažení dat“ assigned to me; optionally plan the doctor for Konturace. */
export async function setupSeries(
  page: Page,
  request: APIRequestContext,
  opts: { lastName: string; plannedDoctorId?: number; fyzik: string },
) {
  const birthNumber = nextBirthNumber()
  const shown = `${birthNumber.slice(0, 6)}/${birthNumber.slice(6)}`
  const intake = await request.post('/api/v1/ct-simulations', {
    headers: { 'X-Api-Key': API_KEY },
    data: { patientId: birthNumber, lastName: opts.lastName, firstName: 'Eva', courseId: 'C1.1', ctSimDate: '2026-09-10' },
  })
  expect(intake.status()).toBe(202)
  await page.getByRole('link', { name: 'Import', exact: true }).click()
  await page.getByRole('row').filter({ hasText: shown }).getByRole('checkbox', { name: `Vybrat ${opts.lastName}` }).check()
  await page.getByRole('button', { name: 'Potvrdit vybrané' }).click()
  await expect(page.getByText(/Hotovo: potvrzeno 1/).first()).toBeVisible()
  await page.getByRole('button', { name: 'Potvrzené', exact: true }).click()
  await page.getByRole('row').filter({ hasText: shown }).getByRole('link', { name: 'otevřít sérii →' }).click()
  await expect(page).toHaveURL(/\/series\/\d+/)
  await pickSetup(page, assignee(page, 'Stažení dat'), opts.fyzik)
  if (opts.plannedDoctorId != null) {
    // The next step already has its planned person (Řešitel set ahead).
    const seriesId = page.url().match(/\/series\/(\d+)/)![1]
    const detail = (await (await page.request.get(`/api/series/${seriesId}`)).json()) as { steps: { id: number; displayName: string }[] }
    const contouring = detail.steps.find((x) => x.displayName === 'Konturace')!
    const res = await page.request.post(`/api/steps/${contouring.id}/assign`, { data: { assigneeUserId: opts.plannedDoctorId, reason: null } })
    expect(res.ok()).toBe(true)
  }
  await page.getByRole('link', { name: /^Moje úkoly/ }).click()
  await expect(page.getByRole('heading', { name: 'Moje úkoly' })).toBeVisible()
  await expect(page.getByRole('row').filter({ hasText: shown })).toBeVisible()
  return shown
}

/** The measured task. `pick`: the form does not pre-fill the doctor, so the person chooses him from the list. */
export async function handOver(page: Page, t: Task, shown: string, lekar: string, pick: boolean) {
  await t.click(page.getByRole('row').filter({ hasText: shown }))
  await expect(page).toHaveURL(/\/series\/\d+/)
  await t.click(nowCard(page).getByRole('button', { name: 'Data jsou stažená' }))
  const form = page.locator('form', { hasText: 'Dokončit Stažení dat' })
  if (pick) {
    await expect(form.getByRole('combobox')).toHaveText(/^– vyberte –/)
    await t.pick(form.getByRole('combobox'), lekar)
  } else {
    // Pre-filled; the person sees the name and could change it.
    await expect(form.getByRole('combobox')).toHaveText(new RegExp(`^${lekar}`))
  }
  await t.click(form.getByRole('button', { name: 'Dokončit', exact: true }))
  await expect(form).toBeHidden()
  await expect(nowCard(page).getByRole('heading', { level: 2 })).toHaveText('Konturace')
}

export { loginSetup, startTask }
