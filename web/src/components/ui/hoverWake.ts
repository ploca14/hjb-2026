import { cloneElement, useState, type PointerEvent as ReactPointerEvent, type ReactElement, type Ref } from 'react'

/** Where the pointer was when a lazy tooltip woke up, so the real trigger can pick up the same hover. */
export type HoverWake = { pointerType: string; clientX: number; clientY: number }

/**
 * Lazy tooltips. A board or table has hundreds of hints (pill, step strip, assignee…), and every UI SDK tooltip
 * mounts its own primitive, a hidden bubble and observers even asleep. A lazy one renders the bare trigger until a
 * mouse or pen first enters it, then mounts the real tooltip and replays that `pointerenter` on the new trigger (see
 * `replayHover`), so the delay and the warm group work as before. Only for triggers that can't be focused or pressed
 * (a span or div): those never need the tooltip before a hover, and their remount can't steal focus or a click.
 * Touch never shows a tooltip, so a tap doesn't wake one either.
 */
export function useHoverWake(eager = false) {
  const [wake, setWake] = useState<HoverWake | null>(null)
  const onPointerEnter = (event: ReactPointerEvent) => {
    if (wake || event.pointerType === 'touch') return
    setWake({ pointerType: event.pointerType, clientX: event.clientX, clientY: event.clientY })
  }
  return { awake: eager || wake !== null, wake, onPointerEnter }
}

/**
 * Replays the waking hover on the real trigger (UI SDK listens for native `pointerenter` and `pointerleave`). The
 * browser never saw the pointer enter this new node, so the next move that is already outside it gets a matching leave.
 */
export function replayHover(el: Element | null, wake: HoverWake | null) {
  if (!el || !wake) return
  const init = { pointerType: wake.pointerType, isPrimary: true }
  el.dispatchEvent(new PointerEvent('pointerenter', { ...init, clientX: wake.clientX, clientY: wake.clientY }))
  const doc = el.ownerDocument
  const check = (move: PointerEvent) => {
    doc.removeEventListener('pointermove', check, true)
    if (move.target instanceof Node && el.contains(move.target)) return
    el.dispatchEvent(new PointerEvent('pointerleave', { ...init, clientX: move.clientX, clientY: move.clientY }))
  }
  doc.addEventListener('pointermove', check, true)
}

/** A trigger that can be lazy: a plain span or div that isn't focusable. Anything else keeps an eager tooltip. */
export function isInertTrigger(render: ReactElement, trigger: { tabIndex?: number }) {
  const props = render.props as { tabIndex?: number }
  return (render.type === 'span' || render.type === 'div') && props.tabIndex == null && trigger.tabIndex == null
}

/** `element` with `ref` added next to its own ref (React 19: a ref is a prop). */
export function withRef<T>(element: ReactElement, ref: Ref<T>) {
  const own = (element.props as { ref?: Ref<T> }).ref
  const both = (value: T | null) => {
    for (const r of [own, ref]) {
      if (typeof r === 'function') r(value)
      else if (r) (r as { current: T | null }).current = value
    }
  }
  return cloneElement(element, { ref: both } as Record<string, unknown>)
}
