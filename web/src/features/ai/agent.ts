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
      if (s.component === 'tooltip' || s.component === 'tabs') return false
      const t = text(s)
      // Opening, closing, cancelling and moving around; never saving.
      return !/^(Hotovo|Dokončit\b|Zrušit\b|Zpět\b|Přehled sérií\b|Zobrazit\b|Skrýt\b|Rozbalit\b|Sbalit\b|Nápověda\b)/.test(t)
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

/** The UI SDK tools for the model, run in this browser. */
export function uiTools(signal: AbortSignal) {
  turnSignal = signal
  return Object.fromEntries(
    agentTools.map(({ name, description, inputSchema }) => [
      name,
      tool({
        description,
        inputSchema: jsonSchema(inputSchema as Parameters<typeof jsonSchema>[0]),
        execute: async (input: unknown) => {
          if (name === 'act') return uiAgent.act(input as Parameters<typeof uiAgent.act>[0], { signal: turnSignal })
          if (name === 'query') return uiAgent.query(input as Parameters<typeof uiAgent.query>[0])
          return uiAgent.snapshot()
        },
      }),
    ]),
  )
}

if (import.meta.env.DEV) (window as unknown as { __uiAgent: typeof uiAgent }).__uiAgent = uiAgent

/** The visible label of the item a step picks, when the step names it by value ("44", "_r_7_"). */
export function itemLabel(ref: string, value: unknown): string | undefined {
  const entry = uiAgent.snapshot().find((e) => e.ref === ref) as { items?: { value?: unknown; label?: string }[] } | undefined
  return entry?.items?.find((i) => String(i.value) === String(value))?.label
}
