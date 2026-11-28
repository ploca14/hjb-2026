import { bindPersistentLayer } from '@ui-sdk/core'

/**
 * Ref callback for the assistant's own overlays (the bar, the cursor). Modal popups such as the contours drawer sit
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
