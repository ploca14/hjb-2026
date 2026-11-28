import { useEffect, useRef } from 'react'

// Escape closes the assistant bar from anywhere on the page, but never takes Escape from something else:
// an open dialog, menu, listbox or popup outside the bar keeps it, as does any handler that already used it.

const POPUP = '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]' // not [popover]: the toast region is one, always open

function popupOpen() {
  return Array.from(document.querySelectorAll<HTMLElement>(POPUP)).some((el) => !el.closest('[data-ai-bar]') && el.getClientRects().length > 0)
}

export function useEscapeToClose({ enabled, onEscape }: { enabled: boolean; onEscape: () => void }) {
  const latest = useRef({ enabled, onEscape })
  useEffect(() => {
    latest.current = { enabled, onEscape }
  })

  useEffect(() => {
    // Checked before anything handles the key: a popup that closes itself on Escape is gone by the bubble phase.
    let blocked = false
    const capture = (e: KeyboardEvent) => {
      if (e.key === 'Escape') blocked = popupOpen()
    }
    const bubble = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || blocked || e.defaultPrevented || !latest.current.enabled) return
      latest.current.onEscape()
    }
    window.addEventListener('keydown', capture, true)
    window.addEventListener('keydown', bubble)
    return () => {
      window.removeEventListener('keydown', capture, true)
      window.removeEventListener('keydown', bubble)
    }
  }, [])
}
