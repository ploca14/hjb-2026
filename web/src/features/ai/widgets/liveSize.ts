import { useSyncExternalStore } from 'react'

/**
 * The size of the card being resized, while the pointer moves. Only that card's size badge reads it, so a resize
 * re-renders one badge per move instead of the whole grid; the layout itself changes on release.
 */
type Live = { i: string; w: number; h: number } | null

let live: Live = null
const listeners = new Set<() => void>()

export function setLiveSize(next: Live) {
  if (next === live || (next && live && next.i === live.i && next.w === live.w && next.h === live.h)) return
  live = next
  for (const l of listeners) l()
}

const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => listeners.delete(l)
}

/** This card's size while it is being resized, or null. */
export function useLiveSize(cardId: string): { w: number; h: number } | null {
  // Returns the shared object (stable between moves that don't change the size), or null for every other card.
  return useSyncExternalStore(subscribe, () => (live?.i === cardId ? live : null))
}
