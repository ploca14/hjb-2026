import { agentActing, uiAgent } from './agent'

/** Shown in the bar when the person used the page while the agent worked. */
export const TAKEN_OVER = 'Převzali jste řízení, asistent se zastavil.'

/** How a person changes a component; the agent reports "agent", awaited handlers and data loads "programmatic". */
const PERSON = new Set(['mouse', 'touch', 'pen', 'keyboard'])

/** Keys that only scroll or modify; pressing them on the page isn't taking over. */
const PASSIVE_KEYS = /^(Shift|Control|Alt|Meta|CapsLock|Fn|PageUp|PageDown|Home|End|ArrowUp|ArrowDown|ArrowLeft|ArrowRight| )$/

const CONTROL = 'button, a, [role=button], [role=option], [role=tab], [role=menuitem], [role=checkbox], label, input, select, textarea'

/** The assistant's own UI (the bar, its cursor) never counts as the person taking over. */
function inAssistant(el: EventTarget | null) {
  return el instanceof Element && !!el.closest('[data-agent-hidden], [data-ai-bar]')
}

function editable(el: Element) {
  return el.closest('input, textarea, select, [contenteditable=""], [contenteditable=true], [role=combobox], [role=listbox]') !== null
}

/** A grab of a scrollbar lands on the scrolling element itself, past its content box. */
function onScrollbar(e: PointerEvent, el: Element) {
  if (el === document.documentElement || el === document.body) return true
  return e.offsetX > el.clientWidth || e.offsetY > el.clientHeight
}

/** What the person pressed, in words the model reads next time („Potvrdit“). */
function named(el: Element) {
  const control = el.closest(CONTROL) ?? el
  const text = (control.getAttribute('aria-label') ?? (control as HTMLElement).innerText ?? '').trim().split('\n')[0]
  return text ? `„${text.slice(0, 60)}“` : 'stránku'
}

/**
 * "The user always wins": while the agent works, any real use of the page outside the assistant (a click or key
 * press, back/forward, a component the person changed) calls `onTakeover` once with what the person did. The event
 * itself is left alone, so the person's click goes through. Scrolling and mouse moves don't count; neither do the
 * agent's own steps (they aren't trusted DOM events and report the source "agent").
 */
export function watchTakeover(onTakeover: (what: string) => void): () => void {
  let done = false
  const fire = (what: string) => {
    if (done) return
    done = true
    onTakeover(what)
  }

  const onPointer = (e: PointerEvent) => {
    const el = e.target
    if (!e.isTrusted || !(el instanceof Element) || inAssistant(el) || onScrollbar(e, el)) return
    fire(`klik na ${named(el)}`)
  }
  const onKey = (e: KeyboardEvent) => {
    const el = e.target
    if (!e.isTrusted || inAssistant(el)) return
    if (PASSIVE_KEYS.test(e.key) && !(el instanceof Element && editable(el))) return
    fire(`klávesa ${e.key} na ${el instanceof Element ? named(el) : 'stránce'}`)
  }
  const onPop = () => fire(`přechod na ${window.location.pathname}`)
  const unsubscribe = uiAgent.subscribe((c) => {
    // A real person's change comes with a trusted pointer or key event (above); one during the agent's own step is its side effect.
    if (PERSON.has(c.source ?? '') && c.key !== 'highlightedValue' && !agentActing()) fire(`změna ${c.label ? `„${c.label}“` : 'na stránce'}`)
  })

  document.addEventListener('pointerdown', onPointer, true)
  document.addEventListener('keydown', onKey, true)
  window.addEventListener('popstate', onPop)
  return () => {
    done = true
    document.removeEventListener('pointerdown', onPointer, true)
    document.removeEventListener('keydown', onKey, true)
    window.removeEventListener('popstate', onPop)
    unsubscribe()
  }
}
