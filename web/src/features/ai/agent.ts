import { jsonSchema, tool } from 'ai'
import { agentTools, createAgent, type AgentAction } from '@ui-sdk/react/agent'
import { createHistory } from '@ui-sdk/react/history'
import type { ObservedChange } from '@ui-sdk/react/observe'

/**
 * The assistant works in the app the way a person does: through the same UI SDK components, by name.
 * Every step passes `allow` first. The bar uses that moment to fly the cursor to the control, and to ask the
 * person before anything that saves (UI SDK "Permissions": the agent fills, the person commits).
 */
export type StepHooks = {
  /** Runs before every step: point at the control and say what's happening. */
  before: (step: AgentAction, signal: AbortSignal) => Promise<void>
  /** Runs for steps that need a person; resolves with their answer. */
  confirm: (step: AgentAction, signal: AbortSignal) => Promise<boolean>
}

let hooks: StepHooks | null = null

export function connectStepHooks(next: StepHooks) {
  hooks = next
  return () => {
    if (hooks === next) hooks = null
  }
}

const text = (s: AgentAction) => String(s.action === 'press' && s.args[0] !== undefined ? s.args[0] : (s.label ?? ''))

/**
 * What the agent may do on its own: find, filter, open and fill. Anything that saves or changes who owns a step
 * waits for the person. An allow-list, so a new button is safe by default.
 */
export function needsPerson(s: AgentAction): boolean {
  if (s.confirm) return true
  const label = s.label ?? ''
  switch (s.action) {
    case 'press': {
      // A popover only opens (e.g. „Vrátit k úpravě“ shows the reason form; its „Vrátit“ is what needs the person).
      if (s.component === 'tooltip' || s.component === 'tabs' || s.component === 'popover') return false
      const t = text(s)
      // Opening, closing, cancelling and moving around; never saving. „Přidat kurz“ and „Kontury kurzu …“ only open a
      // form or the contours drawer; „Uložit kurz“, „Schválit kontury“ and „Vrátit“ save and stay with the person.
      // „Upravit termíny“ only opens the dates dialog; its „Uložit data“ stays with the person.
      return !/^(Hotovo|Dokončit\b|Zrušit\b|Zpět\b|Přehled sérií\b|Zobrazit\b|Skrýt\b|Rozbalit\b|Sbalit\b|Nápověda\b|Přidat kurz$|Kontury kurzu\b|Zavřít kontury$|Upravit termíny$)/.test(t)
    }
    case 'setValue':
    case 'clear':
      // "Řešitel – Plánování" saves straight away; "Předat – Plánování" only fills the completion form.
      return /^Řešitel\b/.test(label)
    default:
      return false
  }
}

export const uiAgent = createAgent({
  allow: async (step, { signal }) => {
    if (!hooks) return false
    await hooks.before(step, signal)
    if (needsPerson(step)) return hooks.confirm(step, signal)
    return true
  },
})

// Changes the person (or the app) made since the agent last looked; sent with the next message.
const observed: ObservedChange[] = []
uiAgent.subscribe((change) => {
  if (change.source !== 'agent') observed.push(change)
})

export function takeObservedChanges(): string[] {
  return observed.splice(0).flatMap((c) => {
    if (!c.label || c.key === 'open' || c.key === 'highlightedValue') return []
    return [`${c.label}: ${JSON.stringify(c.previous)} → ${JSON.stringify(c.value)}`]
  })
}

// Every value change on the page, so "Vrátit změny asistenta" can take back what the agent filled in.
// It can't undo a save; those only happen after the person confirmed.
export const uiHistory = createHistory(uiAgent, { within: () => document.querySelector('main') })

let turnSignal: AbortSignal | undefined

type ActInput = Parameters<typeof uiAgent.act>[0]
/** Checked before an `act` runs; a returned text goes back to the model instead of running the steps. */
export type ActGuard = (input: ActInput) => Promise<string | null>

/** The UI SDK tools for the model, run in this browser. */
export function uiTools(signal: AbortSignal, guard?: ActGuard, approved?: () => string[]) {
  turnSignal = signal
  return Object.fromEntries(
    agentTools.map(({ name, description, inputSchema }) => [
      name,
      tool({
        description,
        inputSchema: jsonSchema(inputSchema as Parameters<typeof jsonSchema>[0]),
        execute: async (input: unknown) => {
          if (name === 'act') {
            const stop = await guard?.(input as ActInput)
            if (stop) return { error: stop }
            const result = await uiAgent.act(input as ActInput, { signal: turnSignal })
            // What the person approved during this act, word for word, so the answer repeats facts, not guesses.
            const cards = approved?.() ?? []
            return cards.length ? { result, approved: cards } : result
          }
          if (name === 'query') return uiAgent.query(input as Parameters<typeof uiAgent.query>[0])
          return uiAgent.snapshot()
        },
      }),
    ]),
  )
}

if (import.meta.env.DEV) (window as unknown as { __uiAgent: typeof uiAgent }).__uiAgent = uiAgent

type Items = { items?: { value?: unknown; label?: string }[] }
const itemsOf = (ref: string) => (uiAgent.snapshot().find((e) => e.ref === ref) as Items | undefined)?.items ?? []

/**
 * The item a step picks, the way a table resolves it: by value ("74"), by its whole label, or by a part of the label
 * that only one item has ("Tuvshin Dana"). -1 when it's ambiguous or unknown.
 */
function findItem(ref: string, value: unknown): number {
  const items = itemsOf(ref)
  const want = String(value ?? '').trim().toLowerCase()
  if (!want) return -1
  const exact = items.findIndex((i) => String(i.value) === String(value) || (i.label ?? '').toLowerCase() === want)
  if (exact >= 0) return exact
  const partial = items.flatMap((i, n) => ((i.label ?? '').toLowerCase().includes(want) ? [n] : []))
  return partial.length === 1 ? partial[0] : -1
}

/** The visible label of the item a step picks, when the step names it by value ("44", "_r_7_"). */
export function itemLabel(ref: string, value: unknown): string | undefined {
  const i = findItem(ref, value)
  return i >= 0 ? itemsOf(ref)[i].label : undefined
}

/** Where that item sits in the component's list (a table's rows are listed in the order they show), or -1. */
export function itemIndex(ref: string, value: unknown): number {
  return findItem(ref, value)
}
