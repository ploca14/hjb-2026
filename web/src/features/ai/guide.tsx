import { useEffect, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { tool } from 'ai'
import { z } from 'zod'
import type { AgentAction } from '@ui-sdk/react/agent'
import { Hand } from 'lucide-react'
import { Button } from '../../components/ui/Button'
import { uiAgent, type ActGuard } from './agent'
import { showAboveBar, targetOf } from './cursor'
import { aboveModals, popoverReset } from './layer'

/**
 * Guide mode: instead of doing a task, the assistant shows the person how to do it, one step at a time. The model
 * calls `guideStep` with a control's ref; the bar shows a step card, a pulsing pointer frames the control, and the
 * tool waits until the person did it themselves (their own change on that control, a click on it, or a new page),
 * or pressed „Další“ / „Přeskočit“ / „Ukončit průvodce“. The agent never acts on the page while guiding.
 */

/** The prompt's guide rules, one separate paragraph appended to SYSTEM. */
export const GUIDE_RULES = `Režim průvodce: když uživatel chce, abys mu ukázal, jak něco udělá sám („ukaž mi, jak…“, „nauč mě…“, „jak se…“, „proveď mě…“), nedělej to za něj, ale proveď ho krok za krokem. („Udělej…“ nebo oznámení typu „Nagy má hotovou konturaci“ dál děláš sám jako dosud.)
- V průvodci na stránce nic neměň: nepoužívej act, ani na přechod na jinou stránku. snapshot, query a findSeries používat smíš.
- Každý úkon ukaž nástrojem guideStep: ref prvku z posledního snapshotu, u tlačítka uvnitř tabulky nebo oblasti a u řádku tabulky i item (text tlačítka, nebo hodnotu či jméno řádku), krátký pokyn ve vykání („Klikněte na Potvrdit.“), step (pořadí) a total (odhad počtu kroků). Jeden guideStep = jeden úkon. Konkrétní hodnoty, které uživatel řekl (pacient, osoba, přístroj), napiš do pokynu: „Vyberte D-anonym David.“
- guideStep počká, až to uživatel udělá, a vrátí, co udělal. Pak udělej snapshot (stránka se mohla změnit) a ukaž další krok. Postup je stejný, jako když to děláš sám: nejdřív správná stránka („Přehled sérií“ v menu), pak „Hledat“, řádek pacienta, tlačítko, pole formuláře.
- Uložení („Dokončit“, „Potvrdit“, „Uložit“) je krok uživatele: ukaž na tlačítko a řekni, ať ho stiskne sám.
- Když guideStep vrátí skipped, pokračuj dalším krokem; když cancelled, už nic neukazuj.
- Nakonec jednou větou shrň, co uživatel udělal, bez dalšího guideStep (např. „Hotovo: konturace u Nagye je dokončená a plánování má D-anonym David.“).`

/** Requests that ask to be shown how, so the agent is kept from acting from the first step. */
const ASKS_FOR_GUIDE = /(^|[\s„"(])(ukaž(te)?\s+mi,?\s+jak|nauč(te)?\s+mě|jak\s+se\s|proveď(te)?\s+mě|provez(te)?\s+mě|průvodce)/iu

export type GuideOutcome = {
  done: 'clicked' | 'changed' | 'navigated' | 'next' | 'skipped' | 'cancelled'
  /** What the person changed, e.g. "Přístroj: → LU3". */
  what?: string
  page: string
}

type Card = { step?: number; total?: number; instruction: string; ref: string; label?: string; item?: string; answer: (o: 'next' | 'skipped' | 'cancelled') => void }

let card: Card | null = null
let target: (() => HTMLElement | null) | null = null
let active = false
let cancelled = false
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((l) => l())
const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => listeners.delete(l)
}

/** Controls whose step is done when their value changes, not on a click (a click only opens or focuses them). */
const VALUE = new Set(['select', 'combobox', 'autocomplete', 'input', 'textarea', 'number-input', 'password-input', 'date-input', 'date-picker', 'time-input', 'slider'])
/** Typing reports every key; the step is done once the person stops typing. */
const TYPED = new Set(['input', 'textarea', 'number-input', 'password-input'])
const TYPED_QUIET_MS = 1200

export const guide = {
  /** A turn starts; guide mode is on when the person asked to be shown how. */
  begin(question: string) {
    active = ASKS_FOR_GUIDE.test(question)
    cancelled = false
  },
  end() {
    active = false
    card = null
    target = null
    emit()
  },
  get active() {
    return active
  },
  /** The person pressed „Ukončit průvodce“ during this turn. */
  get cancelled() {
    return cancelled
  },
}

/** While guiding, the agent doesn't touch the page; the model gets this instead of running the steps. */
export function guideGuard(next?: ActGuard): ActGuard {
  return async (input) =>
    active
      ? 'Jsi v režimu průvodce: na stránce nic neměň (žádné act). Ukaž uživateli další krok nástrojem guideStep a počkej, až ho udělá sám.'
      : (next?.(input) ?? null)
}

const show = (v: unknown) => (typeof v === 'string' ? v : JSON.stringify(v))

function waitForPerson(step: AgentAction, input: Omit<Card, 'answer' | 'ref' | 'label'>, signal: AbortSignal): Promise<GuideOutcome> {
  return new Promise((resolve) => {
    const startPath = window.location.pathname
    let quiet: ReturnType<typeof setTimeout> | undefined
    let lastChange = ''
    const finish = (done: GuideOutcome['done'], what?: string) => {
      clearTimeout(quiet)
      stopChanges()
      document.removeEventListener('click', onClick, true)
      clearInterval(poll)
      signal.removeEventListener('abort', onAbort)
      if (done === 'cancelled') cancelled = true
      card = null
      target = null
      emit()
      resolve({ done, ...(what ? { what } : {}), page: window.location.pathname + window.location.search })
    }
    const stopChanges = uiAgent.subscribe((c) => {
      if (c.source === 'agent' || c.ref !== step.ref || c.key === 'open' || c.key === 'highlightedValue') return
      lastChange = `${c.label ?? step.label ?? c.ref}: ${show(c.previous)} → ${show(c.value)}`
      clearTimeout(quiet)
      if (TYPED.has(step.component)) quiet = setTimeout(() => finish('changed', lastChange), TYPED_QUIET_MS)
      else finish('changed', lastChange)
    })
    const onClick = (e: MouseEvent) => {
      if (VALUE.has(step.component)) return
      const el = target?.()
      if (el && e.target instanceof Node && el.contains(e.target)) setTimeout(() => finish('clicked'), 0)
    }
    document.addEventListener('click', onClick, true)
    // A link or a row may change the page without a click on the framed element (keyboard, menu).
    const poll = setInterval(() => {
      if (window.location.pathname !== startPath) finish(lastChange ? 'changed' : 'navigated', lastChange || undefined)
    }, 200)
    const onAbort = () => finish('cancelled')
    if (signal.aborted) return onAbort()
    signal.addEventListener('abort', onAbort)
    card = { ...input, ref: step.ref, label: step.label, answer: (o) => finish(o) }
    emit()
  })
}

/** The guide's tool for the model. */
export function guideTools(signal: AbortSignal) {
  const guideStep = tool({
    description:
      'Režim průvodce: ukáže uživateli jeden úkon na stránce (rámeček a pokyn v liště) a počká, až ho udělá sám. ' +
      'Vrátí, co udělal: clicked, changed (s tím, co změnil), navigated, next/skipped (tlačítka v liště) nebo cancelled (ukončil průvodce). ' +
      'Nic na stránce nemění.',
    inputSchema: z.object({
      ref: z.string().describe('Ref prvku z posledního snapshotu (nebo jeho přesný label).'),
      item: z.string().optional().describe('U tabulky nebo oblasti: text tlačítka uvnitř nebo hodnota/jméno řádku.'),
      instruction: z.string().describe('Krátký pokyn česky, vykání: „V poli Přístroj vyberte LU3.“'),
      step: z.number().int().optional().describe('Pořadí kroku od 1.'),
      total: z.number().int().optional().describe('Odhad, kolik kroků bude celkem.'),
    }),
    execute: async ({ ref, item, instruction, step, total }): Promise<GuideOutcome | { error: string }> => {
      active = true
      const page = uiAgent.snapshot()
      const entry = page.find((e) => e.ref === ref) ?? page.find((e) => e.label?.toLowerCase() === ref.toLowerCase())
      if (!entry) return { error: `Prvek ${ref} na stránce není. Udělej snapshot a použij ref z něj.` }
      const action: AgentAction = {
        ref: entry.ref,
        component: entry.component,
        label: entry.label,
        action: item === undefined ? 'press' : /table|grid|list/.test(entry.component) ? 'openRow' : VALUE.has(entry.component) ? 'setValue' : 'press',
        args: item === undefined ? [] : [item],
      }
      target = () => targetOf(action)
      const el = target()
      if (!el) return { error: `Prvek ${ref} teď na stránce není vidět. Udělej snapshot.` }
      showAboveBar(el)
      return waitForPerson(action, { step, total, instruction, item }, signal)
    },
  })
  return { guideStep }
}

const useCard = () => useSyncExternalStore(subscribe, () => card)

/** Whether the bar shows a guide step (the activity line gives way to it). */
export function useGuiding() {
  return !!useCard()
}

/** The step card in the bar: what to do now, and the person's way out. */
export function GuideCard() {
  const c = useCard()
  if (!c) return null
  const count = c.step ? `Krok ${c.step}${c.total && c.total >= c.step ? ` ze ${c.total}` : ''}` : 'Další krok'
  return (
    <div
      role="group"
      aria-label="Průvodce"
      data-guide-card
      data-guide-ref={c.ref}
      data-guide-label={c.label ?? ''}
      data-guide-item={c.item ?? ''}
      className="flex flex-col gap-2.5 px-4 py-3"
    >
      <div className="flex flex-col gap-0.5">
        <span className="flex items-center gap-1.5 text-small text-muted">
          <Hand size={14} aria-hidden className="text-action" />
          Průvodce · {count} · udělejte to sami
        </span>
        <span aria-live="polite" data-guide-instruction className="leading-5 font-medium">
          {c.instruction}
        </span>
      </div>
      <div className="flex gap-2">
        <Button size="sm" variant="secondary" onClick={() => c.answer('next')}>
          Další
        </Button>
        <Button size="sm" variant="ghost" onClick={() => c.answer('skipped')}>
          Přeskočit
        </Button>
        <Button size="sm" variant="ghost" onClick={() => c.answer('cancelled')} className="ml-auto text-muted">
          Ukončit průvodce
        </Button>
      </div>
    </div>
  )
}

type Box = { left: number; top: number; width: number; height: number; radius: string }

/** The pulsing frame on the control the person should use now. Follows it while the page scrolls or re-renders. */
export function GuidePointer() {
  const c = useCard()
  const [box, setBox] = useState<Box | null>(null)
  useEffect(() => {
    if (!c) {
      setBox(null)
      return
    }
    let frame = 0
    let el: HTMLElement | null = null
    const tick = () => {
      if (!el?.isConnected) el = target?.() ?? null
      if (el) {
        const r = el.getBoundingClientRect()
        const radius = getComputedStyle(el).borderRadius
        setBox((p) =>
          p && p.left === r.left && p.top === r.top && p.width === r.width && p.height === r.height && p.radius === radius
            ? p
            : { left: r.left, top: r.top, width: r.width, height: r.height, radius },
        )
        document.querySelectorAll('[data-guide-target]').forEach((o) => o !== el && o.removeAttribute('data-guide-target'))
        el.setAttribute('data-guide-target', '')
      } else setBox(null)
      frame = requestAnimationFrame(tick)
    }
    tick()
    return () => {
      cancelAnimationFrame(frame)
      document.querySelectorAll('[data-guide-target]').forEach((o) => o.removeAttribute('data-guide-target'))
    }
  }, [c])
  if (!c || !box) return null
  const below = box.top < 40
  return createPortal(
    // In the top layer like the agent cursor: modal dialogs sit there too, and a plain fixed overlay would stay under
    // them, so the frame would miss every control inside a dialog. pointer-events-none keeps it from taking any click.
    <div ref={aboveModals} aria-hidden data-agent-hidden className={`${popoverReset} pointer-events-none fixed inset-0 z-[70]`}>
      <div
        className="absolute animate-[ai-mention_1.6s_var(--ease-in-out)_infinite] bg-action/5 outline-2 outline-offset-3 outline-action motion-reduce:animate-none"
        style={{ left: box.left, top: box.top, width: box.width, height: box.height, borderRadius: box.radius }}
      />
      <span
        className="absolute flex items-center gap-1 rounded-full bg-action px-2 py-0.5 text-[11px] leading-4 font-medium whitespace-nowrap text-on-strong shadow-pop"
        style={{ left: box.left, top: below ? box.top + box.height + 8 : box.top - 26 }}
      >
        <Hand size={12} aria-hidden />
        {c.step ? `Krok ${c.step}: ` : ''}tady
      </span>
    </div>,
    document.body,
  )
}
