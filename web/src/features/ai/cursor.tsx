import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { elementOf } from '@ui-sdk/react/observe'
import type { AgentAction } from '@ui-sdk/react/agent'
import { itemLabel } from './agent'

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

/** The element a step will touch: the tab, header, button or row it names, else the component itself. */
export function targetOf(step: AgentAction): HTMLElement | null {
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
    case 'toggleRow': {
      const rows = Array.from(root.querySelectorAll<HTMLElement>('tbody tr, [role=row]')).filter((r) => !r.querySelector('th'))
      const want = norm(String(arg ?? ''))
      return rows.find((r) => want && (r.dataset.rowId === String(arg) || norm(r.textContent).includes(want))) ?? rows[0] ?? root
    }
    case 'setValue':
      if (step.component === 'tabs' || step.component === 'segmented-control' || step.component === 'navigation-menu')
        return findByText(root, '[role=tab],[role=radio],button,a', arg) ?? root
      return root
    default:
      return root
  }
}

/** Point at what an answer mentions: hover shows it, click scrolls to it. Separate from the agent's pointer. */
export const mention = {
  show(ref: string | null) {
    clearTimeout(mentionTimer)
    setMention?.(ref ? ((elementOf(ref) as HTMLElement | null) ?? null) : null)
  },
  reveal(ref: string, ms = 2200) {
    const el = elementOf(ref) as HTMLElement | null
    if (!el) return false
    el.scrollIntoView({ block: 'center', behavior: reduce() ? 'auto' : 'smooth' })
    clearTimeout(mentionTimer)
    setMention?.(el)
    mentionTimer = setTimeout(() => setMention?.(null), ms)
    return true
  },
  exists: (ref: string) => !!elementOf(ref),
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
    el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: reduce() ? 'auto' : 'smooth' })
    await wait(reduce() ? 0 : 300, signal)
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
  const [ring, setRing] = useState<DOMRect | null>(null)
  const [mentioned, setMentioned] = useState<HTMLElement | null>(null)
  const [mentionRect, setMentionRect] = useState<DOMRect | null>(null)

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
      setMentionRect(mentioned.isConnected ? mentioned.getBoundingClientRect() : null)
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
        const r = el.getBoundingClientRect()
        setRing((prev) =>
          prev && prev.x === r.x && prev.y === r.y && prev.width === r.width && prev.height === r.height ? prev : r,
        )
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
    <div aria-hidden data-agent-hidden className="pointer-events-none fixed inset-0 z-[70]">
      {mentionRect && (
        <div
          className="absolute animate-[ai-mention_1.6s_var(--ease-in-out)_infinite] rounded-lg bg-info/10 outline-2 outline-offset-2 outline-info motion-reduce:animate-none"
          style={{ left: mentionRect.left, top: mentionRect.top, width: mentionRect.width, height: mentionRect.height }}
        />
      )}
      {showRing && (
        <div
          className="absolute rounded-lg outline-2 outline-offset-2 outline-action/70 transition-opacity duration-200 motion-reduce:transition-none"
          style={{ left: ring.left, top: ring.top, width: ring.width, height: ring.height, opacity: s.visible ? 1 : 0 }}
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
