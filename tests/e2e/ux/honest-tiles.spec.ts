import { expect, test, type APIRequestContext } from '@playwright/test'
import { loginSetup, PASSWORD } from './helpers'

// Rule: every tile with a count is a link, and the list it opens has exactly that count.
// Covers the 4 tiles on Přehled sérií and the 3 personal tiles on Moje úkoly.
// Regression for walkthrough finding 5 ("Čeká na plánujícího 2" opened 58 rows, "K ověření (QA)" was not a link).
// Tiles are counted over all active series; the list's footer says "a–b z N sérií", an empty list shows its empty state.
const PERSONAL_TILES = ['Po termínu', 'Termín dnes', 'Zahájení do 3 dnů']
const TILES = ['Po termínu', 'Zahájení do 3 dnů', 'Čeká na plánujícího', 'K ověření (QA)']

/** A fresh seed has nothing to verify, which would leave the QA tile at 0. Finish one Plánování that needs verification (as fyzik). */
async function ensureSomethingToVerify(request: APIRequestContext) {
  await request.post('/api/auth/login', { data: { userName: 'fyzik', password: PASSWORD } })
  const list = async () => (await (await request.get('/api/series?filter=Mine&pageSize=500')).json()) as { items: { id: number; steps: { step: string; status: string }[]; courses: { requiresVerification: boolean }[] }[]; kpis: { awaitingVerification: number } }
  const before = await list()
  if (before.kpis.awaitingVerification > 0) return
  const row = before.items.find((i) => i.courses.some((c) => c.requiresVerification) && i.steps.some((x) => x.step === 'Planning' && x.status === 'Open'))
  expect(row, 'a series of fyzik with an open Plánování that needs verification').toBeTruthy()
  const detail = (await (await request.get(`/api/series/${row!.id}`)).json()) as { steps: { id: number; step: string; status: string }[] }
  const planning = detail.steps.find((x) => x.step === 'Planning' && x.status === 'Open')!
  const done = await request.post(`/api/steps/${planning.id}/complete`, { data: { nextAssigneeUserId: null, reason: null } })
  expect(done.ok()).toBeTruthy()
  expect((await list()).kpis.awaitingVerification).toBeGreaterThan(0)
}

for (const user of ['admin', 'fyzik', 'lekar']) {
  test(`UX: overview tiles open exactly what they count (${user})`, async ({ page, request }) => {
    await ensureSomethingToVerify(request)
    await loginSetup(page, user)
    await page.goto('/')
    const counts: Record<string, number> = {}
    for (const title of TILES) {
      await page.goto('/')
      const tile = page.getByRole('button', { name: new RegExp(`^\\d+ ${title.replace(/[()]/g, '\\$&')}$`) })
      await expect(tile).toBeVisible()
      const count = Number((await tile.getAttribute('aria-label'))!.split(' ')[0])
      await tile.click()
      await expect(tile).toHaveAttribute('aria-pressed', 'true')
      const rows =
        count === 0
          ? page.getByText('Žádné série neodpovídají filtru')
          : page.getByText(new RegExp(`^\\d+–\\d+ z ${count} sérií$`))
      await expect(rows, `tile "${title}" says ${count}`).toBeVisible()
      counts[title] = count
      // Pressing it again clears the filter.
      await tile.click()
      await expect(tile).toHaveAttribute('aria-pressed', 'false')
    }
    console.log(`TILE COUNTS (${user}) = rows opened:`, JSON.stringify(counts))

    // Moje úkoly / Moje konturace: three personal tiles; the groups' headings ("… · N") add up to the count.
    await page.goto('/my/tasks')
    const mine: Record<string, number> = {}
    for (const title of PERSONAL_TILES) {
      // The tile reads "–" until the tasks have loaded; wait for the number so we never parse the placeholder.
      const tile = page.getByRole('button', { name: new RegExp(`^\\d+ ${title}$`) })
      await expect(tile).toBeVisible()
      const count = Number((await tile.getAttribute('aria-label'))!.split(' ')[0])
      await tile.click()
      await expect(tile).toHaveAttribute('aria-pressed', 'true')
      if (count > 0) await expect(page.locator('section[aria-labelledby^="tasks-"] h2').first()).toBeVisible()
      const sizes = await page.locator('section[aria-labelledby^="tasks-"] h2').allTextContents()
      expect(sizes.reduce((a, t) => a + Number(t.split('·').pop()), 0), `personal tile "${title}" says ${count}`).toBe(count)
      mine[title] = count
      await tile.click()
      await expect(tile).toHaveAttribute('aria-pressed', 'false')
    }
    console.log(`PERSONAL TILE COUNTS (${user}) = rows opened:`, JSON.stringify(mine))
  })
}
