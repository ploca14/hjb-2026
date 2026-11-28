import { expect, type Locator, type Page } from '@playwright/test'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

// Task-cost harness: wraps a Playwright page and counts what a person would have to do for one task, then
// estimates an expert's time with the Keystroke-Level Model (KLM).
//   K keystroke 0.28 s · P pointing 1.1 s · B click 0.1 s · H hand move keyboard<->mouse 0.4 s · M mental step 1.35 s
// 1 M per screen switch and per decision click (`{ decision: true }`, e.g. choosing an option).
// Only actions made through the `Task` methods are counted; setup done outside a task is free.

export const KLM = { K: 0.28, P: 1.1, B: 0.1, H: 0.4, M: 1.35 }

export type TaskCost = {
  task: string
  clicks: number
  keystrokes: number
  screens: number
  mutations: number
  decisions: number
  wallSeconds: number
  klmSeconds: number
}

const REPORT = join(dirname(fileURLToPath(import.meta.url)), 'report.json')

export class Task {
  clicks = 0
  keystrokes = 0
  screens = 0
  mutations = 0
  decisions = 0
  private klm = 0
  private hand: 'mouse' | 'keyboard' | null = null
  private started = Date.now()
  private lastPath: string
  private readonly onNav: (f: { url(): string }) => void
  private readonly onReq: (r: { method(): string; url(): string }) => void

  constructor(
    readonly name: string,
    readonly page: Page,
  ) {
    this.lastPath = new URL(page.url() || 'about:blank', 'http://x').pathname
    this.onNav = (f) => {
      if (f !== this.page.mainFrame()) return
      const path = new URL(f.url()).pathname
      if (path === this.lastPath) return
      this.lastPath = path
      this.screens++
      this.klm += KLM.M
    }
    this.onReq = (r) => {
      if (/^(POST|PUT|PATCH|DELETE)$/.test(r.method()) && new URL(r.url()).pathname.startsWith('/api/')) this.mutations++
    }
    page.on('framenavigated', this.onNav as never)
    page.on('request', this.onReq as never)
  }

  /** Point at a control and click it. `decision` adds a mental step (choosing between options). */
  async click(target: Locator, opts: { decision?: boolean } = {}) {
    this.clicks++
    this.klm += KLM.P + KLM.B + (this.hand === 'keyboard' ? KLM.H : 0)
    this.hand = 'mouse'
    if (opts.decision) {
      this.decisions++
      this.klm += KLM.M
    }
    await target.click()
  }

  /** Type text into a field (one click to focus is counted by the caller's pointing, here: a point + hand move). */
  async fill(target: Locator, text: string) {
    this.klm += KLM.P + KLM.B // focus the field with the mouse
    this.clicks++
    this.klm += KLM.H // hand to keyboard
    this.hand = 'keyboard'
    this.keystrokes += text.length
    this.klm += KLM.K * text.length
    await target.fill(text)
  }

  async press(key: string) {
    this.keystrokes++
    this.klm += KLM.K + (this.hand === 'mouse' ? KLM.H : 0)
    this.hand = 'keyboard'
    await this.page.keyboard.press(key)
  }

  /** Open a combobox and choose an option (2 clicks, 1 decision). */
  async pick(trigger: Locator, option: string) {
    await this.click(trigger)
    await this.click(this.page.getByRole('option', { name: option, exact: true }), { decision: true })
  }

  finish(): TaskCost {
    this.page.off('framenavigated', this.onNav as never)
    this.page.off('request', this.onReq as never)
    const cost: TaskCost = {
      task: this.name,
      clicks: this.clicks,
      keystrokes: this.keystrokes,
      screens: this.screens,
      mutations: this.mutations,
      decisions: this.decisions,
      wallSeconds: round((Date.now() - this.started) / 1000),
      klmSeconds: round(this.klm),
    }
    console.log(
      `[task-cost] ${cost.task}: ${cost.clicks} clicks · ${cost.keystrokes} keys · ${cost.screens} screens · ${cost.mutations} mutations · KLM ${cost.klmSeconds}s · wall ${cost.wallSeconds}s`,
    )
    saveReport(cost)
    return cost
  }
}

const round = (n: number) => Math.round(n * 100) / 100

function saveReport(cost: TaskCost) {
  let all: Record<string, TaskCost> = {}
  try {
    all = JSON.parse(readFileSync(REPORT, 'utf8'))
  } catch {
    /* first task */
  }
  all[cost.task] = cost
  mkdirSync(dirname(REPORT), { recursive: true })
  writeFileSync(REPORT, JSON.stringify(all, null, 2) + '\n')
}

/** Start counting a task on this page. Call `.finish()` when done, then `budget(...)`. */
export function startTask(page: Page, name: string) {
  return new Task(name, page)
}

/** Fails the test when the measured task went over its budget. */
export function budget(cost: TaskCost, max: { maxClicks: number; maxScreens: number; maxKlmSeconds: number }) {
  expect.soft(cost.clicks, `${cost.task}: clicks`).toBeLessThanOrEqual(max.maxClicks)
  expect.soft(cost.screens, `${cost.task}: screens`).toBeLessThanOrEqual(max.maxScreens)
  expect.soft(cost.klmSeconds, `${cost.task}: KLM seconds`).toBeLessThanOrEqual(max.maxKlmSeconds)
}
