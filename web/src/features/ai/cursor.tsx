import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { elementOf } from '@ui-sdk/react/observe'
import type { AgentAction } from '@ui-sdk/react/agent'

/**
 * A second pointer that shows where the agent works. It only points and pulses: the step itself runs through
 * the UI SDK bridge, so what you see is exactly the control that changes.
 */
type CursorState = { x: number; y: number; visible: boolean; clicking: number; ring: DOMRect | null }

let set: ((fn: (s: CursorState) => CursorState) => void) | null = null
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

/** The element a step will touch: the component's own element, then the button or row the step names. */
export function targetOf(step: AgentAction): HTMLElement | null {
  const root = elementOf(step.ref) as HTMLElement | null
  if (!root) return null
  const arg = step.args[0]
  if (step.action === 'press' && typeof arg === 'string') {
    const hit = Array.from(root.querySelectorAll<HTMLElement>('button,[role=button],[role=menuitem]')).find(
      (b) => norm(b.textContent) === norm(arg),
    )
    if (hit) return hit
  }
  if (step.action === 'openRow' || step.action === 'selectRow' || step.action === 'toggleRow') {
    const rows = Array.from(root.querySelectorAll<HTMLElement>('tbody tr, [role=row]')).filter((r) => !r.querySelector('th'))
    const want = norm(String(arg ?? ''))
    return rows.find((r) => want && (r.dataset.rowId === String(arg) || norm(r.textContent).includes(want))) ?? rows[0] ?? root
  }
  return root
}

export const cursor = {
  /** Fly to the element, ring it, and wait until the pointer arrives. */
  async point(el: HTMLElement, signal?: AbortSignal) {
    if (!set) return
    el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: reduce() ? 'auto' : 'smooth' })
    await wait(reduce() ? 0 : 280, signal)
    const r = el.getBoundingClientRect()
    set((s) => ({ ...s, visible: true, x: r.left + Math.min(r.width / 2, 28), y: r.top + r.height / 2, ring: r }))
    await wait(reduce() ? 60 : MOVE_MS, signal)
  },
  async click(signal?: AbortSignal) {
    set?.((s) => ({ ...s, clicking: s.clicking + 1 }))
    await wait(reduce() ? 0 : 220, signal)
  },
  /** Keep the ring on the element while the page re-renders (e.g. a form opening). */
  refresh(el: HTMLElement | null) {
    if (!el) return
    const r = el.getBoundingClientRect()
    set?.((s) => ({ ...s, ring: r }))
  },
  hide() {
    set?.((s) => ({ ...s, visible: false, ring: null }))
  },
}

export function AgentCursor() {
  const [s, setS] = useState<CursorState>(() => ({
    x: window.innerWidth / 2,
    y: window.innerHeight - 60,
    visible: false,
    clicking: 0,
    ring: null,
  }))
  useEffect(() => {
    set = setS
    return () => {
      set = null
    }
  }, [])

  return createPortal(
    <div aria-hidden data-agent-hidden className="pointer-events-none fixed inset-0 z-[70]">
      {s.ring && (
        <div
          className="absolute rounded-lg outline-2 outline-offset-2 outline-action transition-[left,top,width,height,opacity] duration-300 ease-(--ease-out) motion-reduce:transition-none"
          style={{ left: s.ring.left, top: s.ring.top, width: s.ring.width, height: s.ring.height, opacity: s.visible ? 1 : 0 }}
        />
      )}
      <div
        className="absolute top-0 left-0 transition-[transform,opacity] ease-(--ease-in-out) motion-reduce:transition-none"
        style={{
          transform: `translate(${s.x}px, ${s.y}px)`,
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
