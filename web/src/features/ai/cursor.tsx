import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { elementOf } from '@ui-sdk/react/observe'
import type { AgentAction } from '@ui-sdk/react/agent'
import { itemIndex, itemLabel, uiAgent } from './agent'
import { cn } from '../../lib/cn'
import { aboveModals, popoverReset } from './layer'

/**
 * A second pointer that shows where the agent works. It only points and pulses: the step itself runs through
 * the UI SDK bridge, so what you see is exactly the control that changes. It's on only during a turn, and the
 * ring follows its element while the page scrolls or re-renders.
 */
type CursorState = { x: number; y: number; visible: boolean; clicking: number; target: HTMLElement | null }

let set: ((fn: (s: CursorState) => CursorState) => void) | null = null
let setMention: ((el: HTMLElement | null) => void) | null = null
let mentionTimer: ReturnType<typeof setTimeout> | undefined
let active = false
const MOVE_MS = 650
const reduce = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches
const wait = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve) => {
    const t = setTimeout(resolve, ms)
    signal?.addEventListener('abort', () => {
      clearTimeout(t)
      resolve()
    })
  })

const norm = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim().toLowerCase()

function findByText(root: HTMLElement, selector: string, text: unknown) {
  const want = norm(String(text ?? ''))
  if (!want) return null
  const all = Array.from(root.querySelectorAll<HTMLElement>(selector))
  return all.find((e) => norm(e.textContent) === want) ?? all.find((e) => norm(e.textContent).startsWith(want)) ?? null
}

/** A bare input sits inside the box people see (border, background); frame that box instead. */
export function visualBox(el: HTMLElement): HTMLElement {
  if (!/^(INPUT|TEXTAREA)$/.test(el.tagName)) return el
  let node: HTMLElement | null = el.parentElement
  for (let i = 0; node && i < 3; i++, node = node.parentElement) {
    const s = getComputedStyle(node)
    if (parseFloat(s.borderTopWidth) > 0 || s.backgroundColor !== 'rgba(0, 0, 0, 0)') return node
  }
  return el
}

/** The element a step will touch: the tab, header, button or row it names, else the component itself. */
export function targetOf(step: AgentAction): HTMLElement | null {
  const el = rawTargetOf(step)
  return el ? visualBox(el) : null
}

function rawTargetOf(step: AgentAction): HTMLElement | null {
  const root = elementOf(step.ref) as HTMLElement | null
  if (!root) return null
  const arg = itemLabel(step.ref, step.args[0]) ?? step.args[0]
  switch (step.action) {
    case 'press':
      return findByText(root, 'button,[role=button],[role=menuitem],[role=tab]', arg) ?? root
    case 'sortBy':
      return findByText(root, 'th,[role=columnheader]', arg) ?? root.querySelector<HTMLElement>('thead') ?? root
    case 'openRow':
    case 'selectRow':
    case 'toggleRow':
      return rowOf(root, step) ?? root
    case 'setValue':
      if (step.component === 'tabs' || step.component === 'segmented-control' || step.component === 'navigation-menu')
        return findByText(root, '[role=tab],[role=radio],button,a', arg) ?? root
      return root
    default:
      return root
  }
}

/**
 * The row a row step names. Never a guess: pointing at (and naming) the wrong patient is worse than pointing at the
 * table. The item label reads "Příjmení Jméno · RČ · C1"; a row is matched by that name, else by its position.
 */
function rowOf(root: HTMLElement, step: AgentAction): HTMLElement | null {
  const rows = Array.from(root.querySelectorAll<HTMLElement>('tbody tr, [role=row]')).filter((r) => !r.querySelector('th') && !r.dataset.detailFor)
  const text = (r: HTMLElement) => norm(Array.from(r.children, (c) => c.textContent ?? '').join(' '))
  const label = itemLabel(step.ref, step.args[0])
  if (label) {
    // The name alone when only one row has it; the series code isn't always a column.
    const parts = label.split(' · ').map(norm).filter(Boolean)
    const hits = rows.filter((r) => text(r).includes(parts[0]))
    if (hits.length === 1) return hits[0]
  }
  // Same order as the component's items: the aria-rowindex of item i is i + 2 (the header is row 1).
  const i = itemIndex(step.ref, step.args[0])
  return i >= 0 ? (root.querySelector<HTMLElement>(`[aria-rowindex="${i + 2}"]`) ?? null) : null
}

/** The part of the window the assistant bar doesn't cover. */
function freeArea() {
  const bar = document.querySelector<HTMLElement>('[data-ai-bar]')
  return { top: 12, bottom: bar ? bar.getBoundingClientRect().top - 12 : window.innerHeight - 12 }
}

/**
 * Bring the element into view *above* the bar: first inside any inner scroll area, then the page, so it lands in
 * the middle of the free space. Returns whether it had to move.
 */
export function showAboveBar(el: HTMLElement, smooth = !reduce()) {
  el.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  const r = el.getBoundingClientRect()
  const { top, bottom } = freeArea()
  if (r.top >= top && r.bottom <= bottom) return false
  window.scrollBy({ top: r.top + r.height / 2 - (top + bottom) / 2, behavior: smooth ? 'smooth' : 'auto' })
  return true
}

/**
 * Components that are one control. Tables, tab strips, filters, menus and dialogs are whole regions (their rows and
 * options have no ref of their own), so a mention of them stays plain text. An allow-list: a new component is plain.
 */
const ONE_CONTROL = new Set([
  'button', 'toggle', 'switch', 'checkbox', 'radio', 'input', 'textarea', 'number-input', 'password-input', 'date-input',
  'date-picker', 'time-input', 'select', 'combobox', 'autocomplete', 'menu', 'tooltip', 'slider', 'meter', 'progress',
  // A popover is its trigger („Upozornění“); a segmented control only while it is a small switch (see SWITCH_MAX).
  'popover', 'segmented-control',
])
/** A segmented control this narrow is one switch („Zobrazení“); a wider one („Filtr sérií“) is a filter row. */
const SWITCH_MAX = 480

/** A mention may only point at one control: a whole table or region says nothing about what is meant. */
function mentionable(ref: string): HTMLElement | null {
  const component = uiAgent.snapshot().find((e) => e.ref === ref)?.component
  if (!component || !ONE_CONTROL.has(component)) return null
  const el = elementOf(ref) as HTMLElement | null
  if (!el) return null
  const r = el.getBoundingClientRect()
  if (component === 'segmented-control' && r.width > SWITCH_MAX) return null
  return r.width <= RING_MAX.width && r.height <= RING_MAX.height ? el : null
}

/** Point at what an answer mentions: hover shows it, click scrolls to it. Separate from the agent's pointer. */
export const mention = {
  show(ref: string | null) {
    clearTimeout(mentionTimer)
    const el = ref ? mentionable(ref) : null
    if (el) showAboveBar(el)
    setMention?.(el)
  },
  reveal(ref: string, ms = 2200) {
    const el = mentionable(ref)
    if (!el) return false
    showAboveBar(el)
    clearTimeout(mentionTimer)
    setMention?.(el)
    mentionTimer = setTimeout(() => setMention?.(null), ms)
    return true
  },
  /** Whether the ref is on the page and small enough to point at. */
  exists: (ref: string) => !!mentionable(ref),
}

export const cursor = {
  /** A turn starts: the cursor may show. */
  begin() {
    active = true
  },
  /** A turn ends: hide, and ignore anything still on its way. */
  end() {
    active = false
    set?.((s) => ({ ...s, visible: false, target: null }))
  },
  /** Fly to the element, ring it, and wait until the pointer arrives. */
  async point(el: HTMLElement, signal?: AbortSignal) {
    if (!set || !active) return
    const moved = showAboveBar(el)
    await wait(reduce() || !moved ? 0 : 320, signal)
    if (!active || signal?.aborted) return
    const r = el.getBoundingClientRect()
    set((s) => ({ ...s, visible: true, x: r.left + Math.min(r.width / 2, 28), y: r.top + r.height / 2, target: el }))
    await wait(reduce() ? 60 : MOVE_MS, signal)
  },
  async click(signal?: AbortSignal) {
    if (!active) return
    set?.((s) => ({ ...s, clicking: s.clicking + 1 }))
    await wait(reduce() ? 0 : 220, signal)
  },
}

type Box = { left: number; top: number; width: number; height: number; radius: string }

/** Where the element is and how round its corners are, so the ring hugs its shape. Same object if nothing moved. */
function boxOf(el: HTMLElement, prev: Box | null): Box {
  const r = el.getBoundingClientRect()
  const radius = getComputedStyle(el).borderRadius
  if (prev && prev.left === r.left && prev.top === r.top && prev.width === r.width && prev.height === r.height && prev.radius === radius)
    return prev
  return { left: r.left, top: r.top, width: r.width, height: r.height, radius }
}

/** The ring only frames something small enough to read as "this control"; big regions get just the pointer. */
const RING_MAX = { width: 720, height: 140 }

export function AgentCursor() {
  const [s, setS] = useState<CursorState>(() => ({
    x: window.innerWidth / 2,
    y: window.innerHeight - 60,
    visible: false,
    clicking: 0,
    target: null,
  }))
  const [ring, setRing] = useState<Box | null>(null)
  const [mentioned, setMentioned] = useState<HTMLElement | null>(null)
  const [mentionRect, setMentionRect] = useState<Box | null>(null)

  useEffect(() => {
    setMention = setMentioned
    return () => {
      setMention = null
    }
  }, [])

  useEffect(() => {
    if (!mentioned) {
      setMentionRect(null)
      return
    }
    let frame = 0
    const tick = () => {
      setMentionRect((prev) => (mentioned.isConnected ? boxOf(mentioned, prev) : null))
      frame = requestAnimationFrame(tick)
    }
    tick()
    return () => cancelAnimationFrame(frame)
  }, [mentioned])

  useEffect(() => {
    set = setS
    return () => {
      set = null
    }
  }, [])

  // Follow the target every frame while shown: scrolling, a form opening, a re-render.
  useEffect(() => {
    if (!s.visible || !s.target) {
      setRing(null)
      return
    }
    let frame = 0
    const tick = () => {
      const el = s.target
      if (!el || !el.isConnected) setRing(null)
      else {
        setRing((prev) => boxOf(el, prev))
      }
      frame = requestAnimationFrame(tick)
    }
    tick()
    return () => cancelAnimationFrame(frame)
  }, [s.visible, s.target])

  const showRing = ring && ring.width <= RING_MAX.width && ring.height <= RING_MAX.height
  // The pointer sticks to its element too, once it has arrived.
  const x = ring ? ring.left + Math.min(ring.width / 2, 28) : s.x
  const y = ring ? ring.top + Math.min(ring.height / 2, 22) : s.y

  return createPortal(
    <div ref={aboveModals} aria-hidden data-agent-hidden className={cn(popoverReset, 'pointer-events-none fixed inset-0 z-[70]')}>
      {mentionRect && (
        <div
          className="absolute animate-[ai-mention_1.6s_var(--ease-in-out)_infinite] bg-info/10 outline-2 outline-offset-2 outline-info motion-reduce:animate-none"
          style={{ left: mentionRect.left, top: mentionRect.top, width: mentionRect.width, height: mentionRect.height, borderRadius: mentionRect.radius }}
        />
      )}
      {showRing && (
        <div
          className="absolute outline-2 outline-offset-2 outline-action/70 transition-opacity duration-200 motion-reduce:transition-none"
          style={{ left: ring.left, top: ring.top, width: ring.width, height: ring.height, borderRadius: ring.radius, opacity: s.visible ? 1 : 0 }}
        />
      )}
      <div
        className="absolute top-0 left-0 transition-[transform,opacity] ease-(--ease-in-out) motion-reduce:transition-none"
        style={{
          transform: `translate(${x}px, ${y}px)`,
          opacity: s.visible ? 1 : 0,
          transitionDuration: `${MOVE_MS}ms, 200ms`,
        }}
      >
        {s.clicking > 0 && (
          <span
            key={s.clicking}
            className="absolute -top-4 -left-4 size-8 animate-[ai-click_420ms_var(--ease-out)_forwards] rounded-full bg-action/25 motion-reduce:hidden"
          />
        )}
        <svg width="22" height="22" viewBox="0 0 24 24" className="drop-shadow-[0_2px_4px_rgb(0_0_0/0.25)]">
          <path d="M4 2.5 20 11l-7 1.8-3.2 6.7L4 2.5Z" className="fill-action stroke-surface" strokeWidth="1.5" strokeLinejoin="round" />
        </svg>
        <span className="absolute top-5 left-4 rounded-full bg-action px-2 py-0.5 text-[11px] leading-4 font-medium whitespace-nowrap text-on-strong">
          Asistent
        </span>
      </div>
    </div>,
    document.body,
  )
}
