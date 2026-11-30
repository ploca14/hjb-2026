import { expect, type Browser, type Page, type APIRequestContext } from '@playwright/test'
import { lekarInfo, setupSeries } from './hand-over-flow'
import { loginSetup } from './helpers'

// Shared by the Epic A scenarios (complete-*.spec.ts). Setup is free and untracked; only the task itself is measured.

export type Person = { id: number; displayName: string }

export async function meOf(page: Page) {
  return (await (await page.request.get('/api/auth/me')).json()) as Person
}

export async function seriesIdOf(page: Page, shownBirthNumber: string) {
  const list = (await (await page.request.get(`/api/series?filter=All&search=${encodeURIComponent(shownBirthNumber)}&pageSize=5`)).json()) as { items: { id: number }[] }
  return list.items[0]!.id
}

type Detail = { id: number; steps: { id: number; step: string; status: string; courseId: number | null; courseCode: string | null }[]; courses: { id: number }[] }

export const detailOf = async (page: Page, id: number) => (await (await page.request.get(`/api/series/${id}`)).json()) as Detail

/**
 * Free setup: a series (imported from CT intake) whose Stažení dat is completed by `fyzik`, so Konturace is Open and
 * assigned to `lekar`. Returns a page logged in as lekar, on Moje úkoly, with the series row visible.
 */
export async function setupKonturace(
  browser: Browser,
  request: APIRequestContext,
  lastName: string,
  opts: { plannedPlanner?: boolean; startDate?: string; techniqueId?: number } = {},
) {
  const lekar = await lekarInfo(browser)
  const fyzikCtx = await browser.newContext({ baseURL: process.env.APP_URL ?? 'http://localhost:8080' })
  const fp = await fyzikCtx.newPage()
  await loginSetup(fp, 'fyzik')
  const fyzik = await meOf(fp)
  const shown = await setupSeries(fp, request, { lastName, fyzik: fyzik.displayName })
  const id = await seriesIdOf(fp, shown)
  const d = await detailOf(fp, id)
  const dd = d.steps.find((x) => x.step === 'DataDownload')!
  const res = await fp.request.post(`/api/steps/${dd.id}/complete`, { data: { nextAssigneeUserId: lekar.id, reason: null } })
  expect(res.ok(), await res.text()).toBe(true)
  if (opts.techniqueId) {
    const course = (await detailOf(fp, id)).courses[0]!
    const r = await fp.request.put(`/api/courses/${course.id}`, {
      data: { siteId: null, techniqueId: opts.techniqueId, machineId: null, isPlanned: false, isVerified: false, isActive: true, note: null, reason: null, version: (course as unknown as { version: string }).version },
    })
    expect(r.ok(), await r.text()).toBe(true)
  }
  if (opts.plannedPlanner) {
    // Planning already has its person (Řešitel set ahead), so the panel pre-fills the planner.
    const planning = (await detailOf(fp, id)).steps.find((x) => x.step === 'Planning')!
    const r = await fp.request.post(`/api/steps/${planning.id}/assign`, { data: { assigneeUserId: fyzik.id, reason: null } })
    expect(r.ok(), await r.text()).toBe(true)
  }
  await fyzikCtx.close()
  const ctx = await browser.newContext({ baseURL: process.env.APP_URL ?? 'http://localhost:8080' })
  const page = await ctx.newPage()
  await loginSetup(page, 'lekar')
  if (opts.startDate) {
    const cur = (await (await page.request.get(`/api/series/${id}`)).json()) as { ctSimulationDate: string | null; note: string | null; version: string }
    const r = await page.request.put(`/api/series/${id}`, {
      data: { ctSimulationDate: cur.ctSimulationDate, contouringDate: null, startDate: opts.startDate, note: cur.note, reason: null, version: cur.version },
    })
    expect(r.ok(), await r.text()).toBe(true)
  }
  await page.goto('/my/tasks')
  await expect(page.getByRole('row').filter({ hasText: shown })).toBeVisible()
  return { page, ctx, shown, id, lekar, fyzik }
}

/** The series as the API shows it, for asserting what a scenario saved. */
export async function seriesState(page: Page, id: number) {
  const d = (await (await page.request.get(`/api/series/${id}`)).json()) as {
    contouringDate: string | null
    steps: { step: string; status: string; assigneeName: string | null; assigneeUserId: number | null; completedByName: string | null }[]
  }
  const step = (name: string) => d.steps.find((x) => x.step === name)!
  return { contouringDate: d.contouringDate, step }
}

export const APP_TODAY = '2026-09-11'

/**
 * Free setup for Plánování: like setupKonturace, then lekar finishes Konturace (dated today) and the planner is
 * `fyzik`. By default the course has IMRT (QA required) and the QA step is planned for `fyzik`, so the panel pre-fills it;
 * `techniqueId` (a number, or null for none) and `plannedSteps` change that.
 * Returns a page logged in as fyzik, on Moje úkoly.
 */
export async function setupPlanning(
  browser: Browser,
  request: APIRequestContext,
  lastName: string,
  opts: { techniqueId?: number | null; plannedSteps?: ('Verification' | 'RecordAndVerify')[]; startDate?: string } = {},
) {
  const technique = opts.techniqueId === undefined ? 2 : opts.techniqueId
  const k = await setupKonturace(browser, request, lastName, { plannedPlanner: true, techniqueId: technique ?? undefined, startDate: opts.startDate })
  const konturace = (await detailOf(k.page, k.id)).steps.find((x) => x.step === 'Contouring')!
  const done = await k.page.request.post(`/api/steps/${konturace.id}/complete`, { data: { nextAssigneeUserId: k.fyzik.id, reason: null } })
  expect(done.ok(), await done.text()).toBe(true)
  await k.ctx.close()
  const base = process.env.APP_URL ?? 'http://localhost:8080'
  const ctx = await browser.newContext({ baseURL: base })
  const page = await ctx.newPage()
  await loginSetup(page, 'fyzik')
  for (const qa of (await detailOf(page, k.id)).steps.filter((x) => (opts.plannedSteps ?? ['Verification']).includes(x.step as 'Verification') && x.status !== 'NotApplicable')) {
    const r = await page.request.post(`/api/steps/${qa.id}/assign`, { data: { assigneeUserId: k.fyzik.id, reason: null } })
    expect(r.ok(), await r.text()).toBe(true)
  }
  await page.goto('/my/tasks')
  await expect(page.getByRole('row').filter({ hasText: k.shown })).toBeVisible()
  return { page, ctx, shown: k.shown, id: k.id, fyzik: k.fyzik }
}
