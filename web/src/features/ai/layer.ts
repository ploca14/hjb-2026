import { bindPersistentLayer } from '@ui-sdk/core'

/**
 * Ref callback for the assistant's own overlays (the bar, the cursor). Modal popups such as dialogs sit
 * in the browser's top layer and make the rest of the page inert, which would hide the approval card behind them and
 * block its buttons. This puts the overlay in the top layer too (a manual popover) and binds it as a persistent
 * layer, so UI SDK keeps it usable and raises it again above every popup that opens later.
 */
export function aboveModals(el: HTMLElement | null) {
  if (!el || typeof el.showPopover !== 'function') return
  el.popover = 'manual'
  el.showPopover()
  const release = bindPersistentLayer(el)
  return () => {
    release()
    if (el.isConnected && el.matches(':popover-open')) el.hidePopover()
  }
}

/** Undoes the browser's popover defaults (centred box with border, padding and canvas background). */
export const popoverReset = 'm-0 h-auto max-h-none w-auto max-w-none overflow-visible border-0 bg-transparent p-0 text-inherit'

/**
 * Ref callback for the assistant's bar: tells the core how much bottom space it occupies (its height plus its offset
 * from the bottom edge, plus a small gap) through the generic `--overlay-bottom-reserve` variable, so modal dialogs
 * end above it. Follows the real size (pill, open panel) and removes the variable when the bar goes away.
 */
const RESERVE_GAP = 12
export function reservesBottom(el: HTMLElement | null) {
  if (!el || typeof ResizeObserver === 'undefined') return
  const root = document.documentElement
  const measure = () => {
    const top = el.getBoundingClientRect().top
    // The wrapper spans the page width; only its visible child counts, but the wrapper hugs it vertically.
    root.style.setProperty('--overlay-bottom-reserve', `${Math.max(0, Math.round(window.innerHeight - top)) + RESERVE_GAP}px`)
  }
  measure()
  const ro = new ResizeObserver(measure)
  ro.observe(el)
  window.addEventListener('resize', measure)
  return () => {
    ro.disconnect()
    window.removeEventListener('resize', measure)
    root.style.removeProperty('--overlay-bottom-reserve')
  }
}

/** Combines ref callbacks that return cleanups. */
export function refs(...fns: Array<(el: HTMLElement | null) => void | (() => void)>) {
  return (el: HTMLElement | null) => {
    const cleanups = fns.map((f) => f(el))
    return () => cleanups.forEach((c) => c?.())
  }
}
