import { useSyncExternalStore } from 'react'

/**
 * A short note the assistant's pill shows in place of its placeholder („„Pacienti dnes“ je na nástěnce · Vrátit“).
 * Work that started from the pill (the widget builder grows out of it) reports back there, instead of a separate toast
 * stacked over the pill at the same spot.
 */
export type AssistantNotice = { id: number; text: string; action?: { label: string; run: () => void } }

let current: AssistantNotice | null = null
let last = 0
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((l) => l())

/** Shows the note (replacing any other); returns its id for `dismissNotice`. */
export function notifyAssistant(text: string, action?: AssistantNotice['action']) {
  current = { id: ++last, text, action }
  emit()
  return current.id
}

/** Hides the note; with an id only that one, so an old caller can't hide a newer note. */
export function dismissNotice(id?: number) {
  if (!current || (id !== undefined && current.id !== id)) return
  current = null
  emit()
}

const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => listeners.delete(l)
}

export function useAssistantNotice() {
  return useSyncExternalStore(subscribe, () => current)
}
