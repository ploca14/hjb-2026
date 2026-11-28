#!/usr/bin/env node
// Lists every `confirm` (data-agent-confirm) the UI SDK agent bridge reports, per page, from a running dev server.
// Needs the dev build (window.__uiAgent) and Playwright from tests/ai-eval (cd tests/ai-eval && npm ci).
//
//   BASE=http://localhost:5208 SERIES=12 node tools/lint/agent-confirm-table.mjs
//
// Prints a Markdown table: page, component, label, confirm. Dialogs and forms that hold the marks are opened first
// (opening is not a save), the way the assistant would.
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const { chromium } = createRequire(join(root, 'tests', 'ai-eval', 'package.json'))('playwright')
const BASE = process.env.BASE ?? 'http://localhost:5208'
const USER = process.env.USER_NAME ?? 'admin'
const SERIES = process.env.SERIES

const pages = [
  { name: 'Přehled sérií', path: '/' },
  { name: 'Kanban', path: '/kanban' },
  ...(SERIES
    ? [
        { name: `Detail série · hotovo (lékař)`, path: `/series/${SERIES}`, open: [/^(Hotovo|.+ je hotová)$/], user: 'lekar' },
        { name: 'Detail série · Upravit termíny', path: `/series/${SERIES}`, open: [/^Upravit termíny$/] },
        { name: 'Detail série · Další akce', path: `/series/${SERIES}`, open: [/^Další akce série$/] },
      ]
    : []),
  { name: 'Import CT', path: '/import' },
  { name: 'Admin · Uživatelé', path: '/admin/users', open: [/^Nový uživatel$/] },
  { name: 'Admin · Role', path: '/admin/roles' },
  { name: 'Admin · Číselníky', path: '/admin/lookups', open: [/^Přidat/] },
  { name: 'Admin · Problémy v datech', path: '/admin/data-issues' },
  { name: 'Admin · Odchozí zprávy', path: '/admin/outbox' },
]

const browser = await chromium.launch()
const pageFor = new Map()
async function as(user) {
  if (pageFor.has(user)) return pageFor.get(user)
  const page = await (await browser.newContext({ viewport: { width: 1400, height: 900 } })).newPage()
  await page.goto(`${BASE}/login`)
  await page.locator('#userName').fill(user)
  await page.locator('#password').fill('Demo123!')
  await page.keyboard.press('Enter')
  await page.waitForURL((u) => !u.pathname.startsWith('/login'))
  pageFor.set(user, page)
  return page
}

const rows = []
for (const p of pages) {
  const page = await as(p.user ?? USER)
  await page.goto(`${BASE}${p.path}`)
  await page.waitForLoadState('networkidle')
  await page.waitForTimeout(800)
  for (const name of p.open ?? []) {
    const b = page.getByRole('button', { name }).first()
    if (await b.count()) {
      await b.click()
      await page.waitForTimeout(600)
    }
  }
  const found = await page.evaluate(() => {
    const snap = window.__uiAgent.snapshot()
    const marked = snap.filter((e) => e.confirm).map((e) => ({ component: e.component, label: e.label ?? '', confirm: e.confirm }))
    const inDom = document.querySelectorAll('[data-agent-confirm]').length
    return { marked, inDom }
  })
  // The sign-out button is on every page; list it once.
  const shown = found.marked.filter((m) => m.label !== 'Odhlásit se' || p === pages[0])
  if (!shown.length) rows.push([p.name, '–', '–', `(none listed; ${found.inDom} marked elements in the DOM)`])
  for (const m of shown) rows.push([p.name, m.component, m.label, m.confirm])
}
await browser.close()

console.log('| Page | Component | Label | confirm |\n| --- | --- | --- | --- |')
for (const r of rows) console.log(`| ${r.map((c) => String(c).replace(/\|/g, '\\|')).join(' | ')} |`)
