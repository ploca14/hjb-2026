import { expect, test, type Browser, type Locator, type Page } from '@playwright/test'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

// Comprehension kit, capture side. Logs in as each persona, opens the key screens (read-only: nothing is saved) and writes
// cards/<id>/{screen.png, grid.png, blurred.png, targets.json} at 1366×800. Targets are the bounding boxes (screenshot
// pixels) of the elements that are correct first clicks, found by accessible role and name. `questions.json` names the
// target keys per question; every key must resolve here or the capture fails (so questions and boxes cannot drift apart).
// debug/<id>.png (git-ignored) shows the boxes drawn on the screen, for humans only.

const DIR = dirname(fileURLToPath(import.meta.url))
const W = 1366
const H = 800
const PASSWORD = 'Demo123!'
const API_KEY = process.env.INTAKE_API_KEY ?? 'demo-ct-key'
const questions = JSON.parse(readFileSync(join(DIR, 'questions.json'), 'utf8')) as {
  cards: { id: string; persona: string; questions: { id: string; type: string; targets?: string[] }[] }[]
}

type Targets = Record<string, Locator>
type Card = {
  id: string
  persona: 'fyzik' | 'lekar' | 'admin'
  open: (page: Page) => Promise<void>
  targets: (page: Page) => Targets
}

const chip = (page: Page, re: RegExp) =>
  page.locator('button, [role=tab], [role=radio], [role=button]').filter({ hasText: re }).first()
const nowCard = (page: Page) => page.getByRole('region').filter({ hasText: 'Teď na řadě' })
const doneForm = (page: Page) => page.locator('form', { hasText: /Dokončit/ })
const firstRow = (page: Page) => page.getByRole('row').nth(1)

async function tasksPage(page: Page, link: RegExp, heading: string) {
  await page.getByRole('link', { name: link }).click()
  await expect(page.getByRole('heading', { name: heading })).toBeVisible()
  await expect(firstRow(page)).toBeVisible()
}
async function seriesPage(page: Page, link: RegExp, heading: string, patient: string) {
  await tasksPage(page, link, heading)
  await expect(firstRow(page), `seed drift: first row is not ${patient}`).toContainText(patient)
  await firstRow(page).getByText(patient).click()
  await expect(page.getByRole('heading', { name: patient })).toBeVisible()
  await expect(nowCard(page)).toBeVisible()
}
async function doneDialog(page: Page, link: RegExp, heading: string, patient: string) {
  await seriesPage(page, link, heading, patient)
  await nowCard(page).getByRole('button', { name: /hotov/i }).first().click()
  await expect(doneForm(page)).toBeVisible()
  await page.waitForTimeout(400)
}
const goto = (path: string, heading: string) => async (page: Page) => {
  await page.getByRole('link', { name: new RegExp(`^${path}`) }).click()
  await expect(page.getByRole('heading', { name: heading, level: 1 })).toBeVisible()
  await page.waitForTimeout(1500)
}

/** Provoz opens on the real date (a weekend has no data), so step back one working day to show a day with numbers. */
async function opsPage(page: Page) {
  await goto('Provoz', 'Provoz LU1–LU5')(page)
  await page.getByRole('button', { name: 'Předchozí pracovní den' }).click()
  await page.waitForTimeout(1500)
}

const overviewTargets = (page: Page): Targets => ({
  lessThan3Chip: chip(page, /^Méně než 3 dny\s*\d+$/),
  lessThan3Card: page.locator('button, [role=button]').filter({ hasText: /^Zahájení do 3 dnů/ }).first(),
  unfilledChip: chip(page, /^Nezakresleno včas\s*\d+$/),
  mineChip: chip(page, /^Moje\s*\d+$/),
  search: page.getByPlaceholder(/^Hledat RČ/),
  newSeries: page.getByRole('main').getByRole('link', { name: 'Nová série' }).or(page.getByRole('main').getByRole('button', { name: 'Nová série' })),
  newSeriesNav: page.getByRole('link', { name: 'Nová série' }),
  pasteBtn: page.getByRole('button', { name: 'Vložit pacienty' }),
  exportCsv: page.getByRole('button', { name: 'Export CSV' }),
  kanban: page.getByRole('radio', { name: 'Kanban' }).or(page.getByRole('button', { name: 'Kanban' })),
})
const opsTargets = (page: Page): Targets => ({
  today: page.getByRole('button', { name: 'Dnes' }),
  nextDay: page.getByRole('button', { name: 'Další pracovní den' }),
  prevDay: page.getByRole('button', { name: 'Předchozí pracovní den' }),
  dayHeader: page.getByRole('button', { name: /^Vybrat / }).nth(3),
  tabNewStarts: page.getByRole('tab', { name: /Nová nastavení/ }),
})
const importTargets = (page: Page): Targets => ({
  rowCheckbox: page.getByRole('checkbox', { name: /^Vybrat (?!vše)/ }).first(),
  confirmedChip: chip(page, /^Potvrzené$/),
  ariaTab: page.getByRole('tab', { name: 'ARIA' }),
  csvUpload: page.getByRole('button', { name: 'Nahrát CSV' }),
})
const tasksTargets = (patient: string) => (page: Page): Targets => ({
  rowDone: firstRow(page).getByRole('button', { name: 'Hotovo' }),
  rowPatient: firstRow(page).getByText(patient, { exact: false }).first(),
  overdueChip: chip(page, /^Po termínu\s*\d+$/),
  handover: page.getByRole('button', { name: 'Předat kolegovi' }),
  search: page.getByPlaceholder(/^Hledat pacienta/),
})
const seriesTargets = (page: Page): Targets => ({
  doneBtn: nowCard(page).getByRole('button', { name: /hotov/i }).first(),
  editDates: page.getByRole('button', { name: 'Upravit termíny' }),
  historyTab: page.getByRole('tab', { name: /Historie/ }),
  assignee: nowCard(page).getByRole('button', { name: /^Řešitel/ }).or(nowCard(page).getByRole('combobox')).first(),
})
const doneTargets = (page: Page): Targets => ({
  nextAssignee: doneForm(page).getByRole('combobox'),
  cancel: doneForm(page).getByRole('button', { name: 'Zrušit' }),
  confirm: doneForm(page).getByRole('button', { name: 'Potvrdit' }),
})

const CARDS: Card[] = [
  { id: 'fyzik-tasks', persona: 'fyzik', open: (p) => tasksPage(p, /^Moje úkoly/, 'Moje úkoly'), targets: tasksTargets('Sýkorová Zuzana') },
  { id: 'fyzik-series', persona: 'fyzik', open: (p) => seriesPage(p, /^Moje úkoly/, 'Moje úkoly', 'Sýkorová Zuzana'), targets: seriesTargets },
  { id: 'fyzik-done', persona: 'fyzik', open: (p) => doneDialog(p, /^Moje úkoly/, 'Moje úkoly', 'Sýkorová Zuzana'), targets: doneTargets },
  { id: 'fyzik-overview', persona: 'fyzik', open: goto('Přehled sérií', 'Přehled sérií'), targets: overviewTargets },
  { id: 'fyzik-ops', persona: 'fyzik', open: opsPage, targets: opsTargets },
  { id: 'fyzik-import', persona: 'fyzik', open: goto('Import', 'Import'), targets: importTargets },
  { id: 'lekar-tasks', persona: 'lekar', open: (p) => tasksPage(p, /^Moje konturace/, 'Moje konturace'), targets: tasksTargets('Blažková Jana') },
  { id: 'lekar-series', persona: 'lekar', open: (p) => seriesPage(p, /^Moje konturace/, 'Moje konturace', 'Blažková Jana'), targets: seriesTargets },
  { id: 'lekar-done', persona: 'lekar', open: (p) => doneDialog(p, /^Moje konturace/, 'Moje konturace', 'Blažková Jana'), targets: doneTargets },
  { id: 'lekar-overview', persona: 'lekar', open: goto('Přehled sérií', 'Přehled sérií'), targets: overviewTargets },
  { id: 'admin-overview', persona: 'admin', open: goto('Přehled sérií', 'Přehled sérií'), targets: overviewTargets },
  { id: 'admin-ops', persona: 'admin', open: opsPage, targets: opsTargets },
  { id: 'admin-import', persona: 'admin', open: goto('Import', 'Import'), targets: importTargets },
]

async function login(page: Page, user: string) {
  await page.goto('/login')
  await page.locator('#userName').fill(user)
  await page.locator('#password').fill(PASSWORD)
  await page.getByRole('button', { name: 'Přihlásit se' }).click()
  await expect(page.getByText('Odhlásit se')).toBeVisible()
  await page.waitForTimeout(800)
}

/** One CT intake record so Import has a row to review (fixed id: a re-run is a harmless duplicate, not an error). */
async function seedImport(browser: Browser) {
  const ctx = await browser.newContext({ baseURL: test.info().project.use.baseURL })
  const res = await ctx.request.post('/api/v1/ct-simulations', {
    headers: { 'X-Api-Key': API_KEY },
    data: { patientId: '9000000001', lastName: 'Ukázková', firstName: 'Marie', courseId: 'C1.1', ctSimDate: '2026-09-10' },
  })
  expect([202, 409]).toContain(res.status())
  await ctx.close()
}

const BLUR = 'body { filter: blur(6px) !important; }'
const GRID_JS = ({ w, h }: { w: number; h: number }) => {
  const box = document.createElement('div')
  box.id = '__grid'
  box.style.cssText = `position:fixed;inset:0;z-index:2147483647;pointer-events:none;font:11px/1 monospace;`
  for (let x = 100; x < w; x += 100) {
    box.insertAdjacentHTML('beforeend', `<div style="position:absolute;left:${x}px;top:0;width:0;height:100%;border-left:1px dashed rgba(220,0,0,.55)"></div><div style="position:absolute;left:${x + 2}px;top:0;color:#c00;background:#fffd;padding:1px 2px">${x}</div>`)
  }
  for (let y = 100; y < h; y += 100) {
    box.insertAdjacentHTML('beforeend', `<div style="position:absolute;top:${y}px;left:0;height:0;width:100%;border-top:1px dashed rgba(220,0,0,.55)"></div><div style="position:absolute;top:${y + 2}px;left:2px;color:#c00;background:#fffd;padding:1px 2px">${y}</div>`)
  }
  document.body.appendChild(box)
}
const BOXES_JS = (boxes: { k: string; x: number; y: number; width: number; height: number }[]) => {
  const box = document.createElement('div')
  box.style.cssText = 'position:fixed;inset:0;z-index:2147483647;pointer-events:none;font:11px/1 sans-serif;'
  for (const b of boxes) {
    box.insertAdjacentHTML('beforeend', `<div style="position:absolute;left:${b.x}px;top:${b.y}px;width:${b.width}px;height:${b.height}px;outline:3px solid #00a651;background:rgba(0,166,81,.15)"></div><div style="position:absolute;left:${b.x}px;top:${Math.max(0, b.y - 14)}px;color:#fff;background:#00a651;padding:1px 3px">${b.k}</div>`)
  }
  document.body.appendChild(box)
}

async function boxOf(l: Locator, key: string) {
  const b = await l.first().boundingBox({ timeout: 5000 })
  if (!b) throw new Error(`target "${key}" has no box`)
  // clamp to the visible viewport: the screenshot is only the viewport
  const x = Math.max(0, b.x)
  const y = Math.max(0, b.y)
  const x2 = Math.min(W, b.x + b.width)
  const y2 = Math.min(H, b.y + b.height)
  if (x2 <= x || y2 <= y) throw new Error(`target "${key}" is outside the 1366×800 viewport (${JSON.stringify(b)})`)
  return { x: Math.round(x), y: Math.round(y), width: Math.round(x2 - x), height: Math.round(y2 - y) }
}

test.beforeAll(async ({ browser }) => {
  await seedImport(browser)
})

for (const persona of ['fyzik', 'lekar', 'admin'] as const) {
  test(`capture cards: ${persona}`, async ({ page }) => {
    await login(page, persona)
    for (const card of CARDS.filter((c) => c.persona === persona)) {
      await page.goto('/')
      await page.waitForTimeout(500)
      await card.open(page)
      await page.mouse.move(W - 5, H - 5) // park the pointer: no hover styling in the shot
      const spec = questions.cards.find((c) => c.id === card.id)
      expect(spec, `no questions for ${card.id}`).toBeTruthy()
      const wanted = [...new Set(spec!.questions.flatMap((q) => q.targets ?? []))]
      const locs = card.targets(page)
      const targets: Record<string, { x: number; y: number; width: number; height: number }> = {}
      for (const k of wanted) {
        expect(locs[k], `${card.id}: no target "${k}" defined in capture.spec.ts`).toBeTruthy()
        targets[k] = await boxOf(locs[k], `${card.id}.${k}`)
      }

      const out = join(DIR, 'cards', card.id)
      mkdirSync(out, { recursive: true })
      await page.screenshot({ path: join(out, 'screen.png') })
      await page.evaluate(GRID_JS, { w: W, h: H })
      await page.screenshot({ path: join(out, 'grid.png') })
      await page.evaluate(() => document.getElementById('__grid')?.remove())
      const style = await page.addStyleTag({ content: BLUR })
      await page.screenshot({ path: join(out, 'blurred.png') })
      await style.evaluate((el) => el.remove())
      mkdirSync(join(DIR, 'debug'), { recursive: true })
      await page.evaluate(BOXES_JS, Object.entries(targets).map(([k, b]) => ({ k, ...b })))
      await page.screenshot({ path: join(DIR, 'debug', `${card.id}.png`) })
      await page.evaluate(() => document.body.lastElementChild?.remove())

      writeFileSync(join(out, 'targets.json'), JSON.stringify({ card: card.id, viewport: { width: W, height: H }, targets }, null, 2) + '\n')
    }
  })
}
