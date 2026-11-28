import { jsonSchema, tool } from 'ai'
import { agentTools, createAgent, type AgentAction } from '@ui-sdk/react/agent'
import { elementOf, type ObservedChange } from '@ui-sdk/react/observe'
import { api, unwrap } from '../../app/api'
import { BLOCKED, grantStep, revokeGrant, settleGrant, takeBlockedWrites } from './write-gate'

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
  /** True while the agent must not touch the page at all (guide mode), including the bridge's own search. */
  paused?: () => boolean
}

let hooks: StepHooks | null = null

export function connectStepHooks(next: StepHooks) {
  hooks = next
  return () => {
    if (hooks === next) hooks = null
  }
}

/**
 * The button that opens a step's completion form. „Teď na řadě“ names it after the step („Konturace je hotová“, with
 * „: <kurz>“ when there are several); the step panel still says „Hotovo“. Opening the form saves nothing.
 */
export const DONE_BUTTON = /^(Hotovo|CT simulace je hotová|Data jsou stažená|Konturace je hotová|Plán je hotový|Ověření je hotové|Zadáno do R&V|Léčba zahájena)(?!\p{L})/u

/**
 * A field that changes who is responsible for a step and saves at once: „Řešitel – Plánování“ in the step's details,
 * „Řešitel kroku Konturace: K-anonym Aleš“ in „Teď na řadě“ (older builds: „Změnit řešitele kroku …“).
 */
export const ASSIGNEE_FIELD = /^(Řešitel( –| kroku) |(Změnit|Přiřadit) řešitele kroku )/

/** The step an assignee field is for: „Řešitel kroku Konturace: K-anonym Aleš“ → „Konturace“. */
export const assigneeStep = (label: string) => label.replace(ASSIGNEE_FIELD, '').replace(/:.*$/, '').trim()

const text = (s: AgentAction) => String(s.action === 'press' && s.args[0] !== undefined ? s.args[0] : (s.label ?? ''))

/**
 * What the agent may do on its own: find, filter, open and fill. Anything that saves or changes who owns a step
 * waits for the person.
 *
 * The app says it first: every control that saves carries `data-agent-confirm="<Czech sentence>"` (AGENTS.md
 * § Conventions), and a step on it arrives with `step.confirm`. That is authoritative. The allow-list below is the
 * fallback for unmarked controls, so a new button nobody marked still asks.
 */
export function needsPerson(s: AgentAction): boolean {
  if (s.confirm) return true
  const label = s.label ?? ''
  switch (s.action) {
    case 'press': {
      // A popover only opens (e.g. „Vrátit k úpravě“ shows the reason form; its „Vrátit“ is what needs the person).
      if (s.component === 'tooltip' || s.component === 'tabs' || s.component === 'popover') return false
      const t = text(s)
      // Opening, closing, cancelling and moving around; never saving. The done button („Konturace je hotová“) only
      // opens the completion form. „Přidat kurz“ and „Kontury kurzu …“ only open a form or the contours drawer;
      // „Uložit kurz“, „Schválit kontury“ and „Vrátit“ save and stay with the person.
      // „Upravit termíny“ only opens the dates dialog; its „Uložit data“ stays with the person. „Celá historie“ opens the
      // history tab, „Otevřít kontury“ the contours drawer. The dashboard's day controls only move the shown day.
      if (DONE_BUTTON.test(t)) return false
      if (/^(Dokončit\b|Zrušit\b|Zpět\b|Přehled sérií\b|Zobrazit\b|Skrýt\b|Rozbalit\b|Sbalit\b|Nápověda\b|Přidat kurz$|Kontury kurzu\b|Kontury C\d|Otevřít kontury$|Zavřít kontury$|Upravit termíny$|Celá historie$|Dnes$|Předchozí pracovní den$|Další pracovní den$|Vybrat (po|út|st|čt|pá) \d)/.test(t)) return false
      // The „Nová série“ wizard: opening it and walking its steps saves nothing; only „Založit sérii“ does.
      return !/^(Nová série$|Další$|Přeskočit$|Upravit: |Použít tohoto pacienta$|Přidat další kurz$|Zahodit$|Pokračovat v úpravách$)/.test(t)
    }
    case 'moveCard':
      // A kanban move completes or reopens a step.
      return true
    case 'setValue':
    case 'clear':
      // "Řešitel – Plánování" and "Řešitel kroku …" save straight away; "Předat – Plánování" only fills the completion form.
      return ASSIGNEE_FIELD.test(label)
    default:
      return false
  }
}

/**
 * Components that only open other places: the main menu, tabs, sections, pages. When a step names a control that
 * isn't on the page, the bridge opens each of their items in turn to look for it (UI SDK "Behind a Closed Tab or
 * Section"). On stage that reads as the assistant wandering through the app, so the only openings allowed are the
 * ones the model asked for by name in the current call.
 */
const REVEALERS = new Set(['navigation-menu', 'tabs', 'accordion', 'collapsible', 'pagination'])

/** What the model named in the `act` or `query` call that's running: refs, labels, places before „>“, item texts. */
let named: string[] = []

const fold = (v: unknown) =>
  String(v ?? '')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()

function namesIn(steps: { ref?: unknown; args?: unknown }[]): string[] {
  return steps.flatMap((s) => {
    const ref = typeof s.ref === 'string' ? s.ref : ''
    const args = Array.isArray(s.args) ? s.args.filter((a) => typeof a === 'string' || typeof a === 'number') : []
    return [ref, ...ref.split('>'), ...args].map(fold).filter(Boolean)
  })
}

/** A step the bridge made up while searching: it opens a menu item, tab, section or page the model never named. */
export function isProbe(step: AgentAction): boolean {
  if (!REVEALERS.has(step.component)) return false
  const own = [step.ref, step.label, ...step.args.flatMap((a) => [a, itemLabel(step.ref, a)])].map(fold).filter(Boolean)
  return !named.some((n) => own.some((o) => o === n || (n.length >= 3 && o.length >= 3 && (o.includes(n) || n.includes(o)))))
}

/**
 * The menu link a step picks („Přehled sérií“, or its value "/"). The bridge's setValue on a navigation menu only
 * opens an item, which for a plain link does nothing, so the step clicks the link itself, like a person would.
 */
function menuLink(step: AgentAction): HTMLAnchorElement | null {
  if (step.component !== 'navigation-menu' || step.action !== 'setValue') return null
  const root = elementOf(step.ref) as HTMLElement | null
  const arg = String(step.args[0] ?? '')
  const want = fold(itemLabel(step.ref, arg) ?? arg).split(',')[0].trim()
  const links = Array.from(root?.querySelectorAll<HTMLAnchorElement>('a[href]') ?? [])
  return links.find((a) => a.getAttribute('href') === arg) ?? (want ? links.find((a) => fold(a.textContent).startsWith(want)) : undefined) ?? null
}

/** Where a menu step of the running `act` call went, so the result can say so (the bridge itself reports a refusal). */
let navigatedTo: string | null = null

async function follow(link: HTMLAnchorElement, signal: AbortSignal) {
  const from = window.location.href
  link.click()
  for (let i = 0; i < 30 && window.location.href === from && !signal.aborted; i++) await new Promise((r) => setTimeout(r, 50))
  // Let the new page mount its components before the next step or snapshot.
  await new Promise((r) => setTimeout(r, 400))
  navigatedTo = window.location.pathname + window.location.search
}

/**
 * Set while a step runs for the person (the × on a field the agent filled): no cursor, no card. It only puts a value
 * back, so it never rides on an earlier approval either (write gate).
 */
let forPerson = false

/** Set while the agent opens a search's results list itself (showResults): no cursor, no activity line, no card. */
let quietly = false

export const uiAgent = createAgent({
  allow: async (step, { signal }) => {
    if (quietly) {
      revokeGrant()
      return true
    }
    if (forPerson) {
      revokeGrant()
      return true
    }
    // Guide mode: the agent doesn't touch the page at all, not even a menu link or the bridge's own search.
    if (!hooks || hooks.paused?.()) return false
    // Refused quietly: no cursor, no activity line, no card. The step then fails as "not found" (see uiTools).
    if (isProbe(step)) return false
    const link = menuLink(step)
    if (link) {
      await hooks.before(step, signal)
      revokeGrant()
      await follow(link, signal)
      // The bridge's own setValue would only leave the menu "open"; the link was followed instead.
      return false
    }
    await hooks.before(step, signal)
    // The write gate (write-gate.ts) lets a save through only inside a step the person approved here.
    if (needsPerson(step)) {
      const yes = await hooks.confirm(step, signal)
      if (yes) grantStep()
      else revokeGrant()
      return yes
    }
    revokeGrant()
    return true
  },
})

/**
 * A search-as-you-type combobox (the patient search in „Nová série“) searches on the bridge's setQuery, but its
 * results come a moment later (debounce + request), after the act has returned. Wait for them, open the list so the
 * person sees what was found, and put the items on the step's result, so the model can pick one in the next call.
 */
async function showResults(raw: ActResult, steps: { action?: unknown; args?: unknown[] }[], signal: AbortSignal | undefined) {
  const done = (raw.steps ?? []) as { step: number; ref?: string; items?: unknown }[]
  for (const entry of done) {
    const asked = steps[entry.step]
    const ref = entry.ref
    if (asked?.action !== 'setQuery' || !ref) continue
    if (uiAgent.snapshot().find((e) => e.ref === ref)?.component !== 'combobox') continue
    if (String(asked.args?.[0] ?? '').trim().length < 2) continue
    // The search starts after its debounce; until then the list still shows the previous query's items.
    await new Promise((r) => setTimeout(r, 400))
    for (let waited = 0; waited < 4000 && !signal?.aborted && !itemsOf(ref).length; waited += 150) await new Promise((r) => setTimeout(r, 150))
    if (signal?.aborted) return
    quietly = true
    try {
      await uiAgent.act({ steps: [{ ref, action: 'setOpen', args: [true] }] } as Parameters<typeof uiAgent.act>[0])
    } finally {
      quietly = false
    }
    entry.items = itemsOf(ref).map((i) => ({ value: i.value, label: i.label }))
  }
}

/** After „Založit sérii“ the dialog opens the new series; say which one, from the API, so the answer names facts. */
async function createdSeries(signal?: AbortSignal): Promise<string | null> {
  for (let waited = 0; waited < 8000 && !signal?.aborted; waited += 200) {
    const id = /^\/series\/(\d+)/.exec(window.location.pathname)?.[1]
    if (id) {
      try {
        const s = await unwrap(api.GET('/api/series/{id}', { params: { path: { id: Number(id) } } }))
        const courses = s.courses.map((c) => [c.code, c.siteName, c.techniqueName, c.machineName].filter(Boolean).join(' ')).join('; ')
        return `Založena série ${s.code} pacienta ${s.patient.lastName} ${s.patient.firstName}${courses ? `, kurz ${courses}` : ', bez kurzu'}; otevřený je její detail.`
      } catch {
        return null
      }
    }
    await new Promise((r) => setTimeout(r, 200))
  }
  return null
}

// Changes the person (or the app) made since the agent last looked; sent with the next message.
const observed: ObservedChange[] = []
uiAgent.subscribe((change) => {
  if (change.source !== 'agent' && !agentActing()) observed.push(change)
})

/** What the person put back with the × on a field (those steps run through the bridge, so they read as "agent"). */
const reverted: string[] = []

export function takeObservedChanges(): string[] {
  const changes = observed.splice(0).flatMap((c) => {
    if (!c.label || c.key === 'open' || c.key === 'highlightedValue') return []
    return [`${c.label}: ${JSON.stringify(c.previous)} → ${JSON.stringify(c.value)}`]
  })
  return [...changes, ...reverted.splice(0)]
}

/**
 * Runs steps the person asked for (putting back a value the agent filled): through the same bridge, so the form's
 * own change handling runs, but without the agent's pointer or an approval card. The next message tells the model.
 */
export async function actForPerson(steps: { ref: string; action: string; args?: unknown[] }[], note: string) {
  forPerson = true
  try {
    return await uiAgent.act({ steps } as Parameters<typeof uiAgent.act>[0])
  } finally {
    forPerson = false
    reverted.push(note)
  }
}

let turnSignal: AbortSignal | undefined

/**
 * While an act runs (and a moment after): a step can make another component report a "mouse" change, e.g. pressing
 * „Další“ closes the open patient combobox on focus-out. That is the agent's doing, not the person taking over.
 */
let actingUntil = 0
export const agentActing = () => Date.now() < actingUntil

/** The title the approval card for „Založit sérii“ starts with (AiAssistant builds it). */
export const NEW_SERIES_CARD = 'Založit sérii'

type ActInput = Parameters<typeof uiAgent.act>[0]
/** Checked before an `act` runs; a returned text goes back to the model instead of running the steps. */
export type ActGuard = (input: ActInput) => Promise<string | null>

/** The UI SDK tools for the model, run in this browser. */
export function uiTools(signal: AbortSignal, guard?: ActGuard, approved?: () => string[], onBlocked?: (writes: string[]) => void) {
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
            const steps = (input as { steps?: { ref?: unknown; args?: unknown }[] }).steps ?? []
            named = namesIn(steps)
            navigatedTo = null
            try {
              actingUntil = Infinity
              const raw = await uiAgent.act(input as ActInput, { signal: turnSignal }).finally(() => {
                actingUntil = Date.now() + 300
                settleGrant()
              })
              // A save a step set off goes out a few microtasks after the press; let the gate see it.
              await new Promise((r) => setTimeout(r, 200))
              await showResults(raw, steps as { action?: unknown; args?: unknown[] }[], turnSignal)
              const stopped = takeBlockedWrites()
              if (stopped.length) {
                onBlocked?.(stopped)
                return {
                  error: `${BLOCKED} Krok spustil uložení (${stopped.join(', ')}), které člověk neschválil, a to se neodeslalo; nic se neuložilo. Řekni to člověku po pravdě a nic dalšího neukládej.`,
                }
              }
              const skipped = raw.error && raw.error.step < steps.length - 1
              const result = navigatedTo
                ? {
                    ok: true,
                    page: navigatedTo,
                    note: `Přešel jsem na stránku ${navigatedTo}.${skipped ? ' Kroky po přechodu neproběhly, pošli je znovu.' : ''}`,
                    controls: pageControls(),
                  }
                : withNotHereHint(raw)
              // What the person approved during this act, word for word, so the answer repeats facts, not guesses.
              const cards = approved?.() ?? []
              const created = cards.some((c) => c.startsWith(NEW_SERIES_CARD)) ? await createdSeries(turnSignal) : null
              return cards.length ? { result, approved: cards, ...(created ? { created } : {}) } : result
            } finally {
              named = []
              navigatedTo = null
            }
          }
          if (name === 'query') {
            const q = input as Parameters<typeof uiAgent.query>[0]
            named = namesIn([{ ref: (q as { within?: unknown }).within }])
            try {
              return await uiAgent.query(q)
            } finally {
              named = []
            }
          }
          return uiAgent.snapshot()
        },
      }),
    ]),
  )
}

type ActResult = Awaited<ReturnType<typeof uiAgent.act>>

/** A step on a control that isn't here fails as "No component …"; say plainly what to do instead of searching. */
function withNotHereHint(result: ActResult): ActResult {
  const message = result.error?.message ?? ''
  const missing = /^No component "([^"]*)"/.exec(message)?.[1]
  if (!result.error || !missing) return result
  const hint = `Ovládací prvek „${missing}“ na této stránce není a jinde ho nehledám. Nejdřív přejdi na správnou stránku (krok setValue na „Hlavní menu“, např. „Přehled sérií“) nebo otevři záložku, kde je, a pak krok zopakuj.`
  return { ...result, error: { ...result.error, message: `${hint} ${message}` } }
}

/** Kinds that only explain something; listing them would just crowd the page summary. */
const NOT_CONTROLS = new Set(['tooltip', 'toast', 'toaster', 'toast-region'])

/**
 * The controls on the page now, compact, sent with each message so the model rarely needs a snapshot round:
 * `c12 Hledat (search-field)`. Hidden, off-page and help-only components are left out.
 */
export function pageControls(max = 1500): string {
  const lines: string[] = []
  let length = 0
  for (const e of uiAgent.snapshot()) {
    if (!e.label || e.offPage || NOT_CONTROLS.has(e.component) || /^(Nápověda|Vysvětlivka)\b/.test(e.label)) continue
    // Menu and tabs also list their items, so the model knows where it can go without opening each one.
    const items = REVEALERS.has(e.component) && e.component !== 'pagination' && e.items?.length
      ? `: ${e.items.map((i) => i.label.split(',')[0].trim()).join(' | ')}`
      : ''
    const line = `${e.ref} ${e.label.replace(/\s+/g, ' ').slice(0, 60)} (${e.component}${e.actions.length ? '' : ', neaktivní'})${items}`
    if (length + line.length > max) {
      lines.push('…')
      break
    }
    lines.push(line)
    length += line.length + 2
  }
  return lines.join('; ')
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
