import { useEffect, useRef, useState } from 'react'

// Push-to-talk with ⌥ Option (Alt elsewhere), anywhere in the app:
// - hold it alone for HOLD_MS: dictation runs until the key goes up;
// - double-tap it: dictation is locked on (hands-free) until a single tap, Escape or the mic button.
// Option used as a modifier (Option+key, Option+click, scrolling, selecting text) never counts.
// Libraries (tinykeys, react-hotkeys-hook) bind key combos, not modifier-only hold/double-tap, hence this hook.

const HOLD_MS = 250
const DOUBLE_TAP_MS = 350

export const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent)
export const optionKey = isMac ? '⌥' : 'Alt'

/** The footer hint, so the shortcut is discoverable; the mic button does the same without it. */
export const pushToTalkHint = `Podržte ${optionKey} a mluvte`

export type PushToTalkMode = 'hold' | 'lock'

type Options = {
  /** False while the assistant works or an approval waits: Option then does nothing. */
  enabled: boolean
  /** Dictation is running (from any source); when it ends by itself, the mode resets. */
  listening: boolean
  /** Start dictation in this mode. Return false if nothing started. */
  onStart: (mode: PushToTalkMode) => boolean
  /** Key released (hold), single tap / Escape (lock), or the window lost focus. */
  onStop: () => void
}

/** Returns the running mode, or null. */
export function usePushToTalk({ enabled, listening, onStart, onStop }: Options): PushToTalkMode | null {
  const [mode, setMode] = useState<PushToTalkMode | null>(null)
  const latest = useRef({ enabled, onStart, onStop })
  useEffect(() => {
    latest.current = { enabled, onStart, onStop }
  })
  const modeRef = useRef<PushToTalkMode | null>(null)

  // Dictation ended some other way (mic button, auto-stop, error): forget the mode.
  const [wasListening, setWasListening] = useState(listening)
  if (wasListening !== listening) {
    setWasListening(listening)
    if (!listening && mode) setMode(null)
  }
  useEffect(() => {
    if (!listening) modeRef.current = null
  }, [listening])

  useEffect(() => {
    let holdTimer: ReturnType<typeof setTimeout> | undefined
    let down = false // Option is down, alone so far
    let lastTapAt = 0

    const set = (m: PushToTalkMode | null) => {
      modeRef.current = m
      setMode(m)
    }
    const start = (m: PushToTalkMode) => {
      if (latest.current.enabled && latest.current.onStart(m)) set(m)
    }
    const stop = () => {
      if (!modeRef.current) return false
      set(null)
      latest.current.onStop()
      return true
    }
    const disarm = () => {
      clearTimeout(holdTimer)
      holdTimer = undefined
      down = false
      lastTapAt = 0
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Alt') {
        if (e.repeat || down) return
        if (e.ctrlKey || e.metaKey || e.shiftKey) return disarm()
        down = true
        if (modeRef.current || !latest.current.enabled) return // a tap while locked stops on keyup
        holdTimer = setTimeout(() => {
          holdTimer = undefined
          lastTapAt = 0
          start('hold')
        }, HOLD_MS)
        return
      }
      if (e.key === 'Escape' && modeRef.current === 'lock') {
        e.preventDefault()
        e.stopPropagation() // stop dictating, don't close the bar
        stop()
        return
      }
      // Option + another key is a modifier combo (special characters, shortcuts): never dictation.
      disarm()
    }
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key !== 'Alt') return
      const wasDown = down
      const short = holdTimer !== undefined
      clearTimeout(holdTimer)
      holdTimer = undefined
      down = false
      const m = modeRef.current
      if (m === 'hold' || (m === 'lock' && wasDown)) {
        // Hold: key released. Lock: a single tap ends it.
        stop()
        lastTapAt = 0
        e.preventDefault() // Windows/Linux: a lone Alt release would move focus to the browser menu
        return
      }
      if (!wasDown || !short) return
      const now = performance.now()
      if (lastTapAt && now - lastTapAt <= DOUBLE_TAP_MS) {
        lastTapAt = 0
        start('lock')
        e.preventDefault()
      } else lastTapAt = now
    }
    const onBlur = () => {
      const m = modeRef.current
      disarm()
      if (m === 'hold') stop() // the keyup will never come
    }

    window.addEventListener('keydown', onKeyDown, true)
    window.addEventListener('keyup', onKeyUp, true)
    window.addEventListener('pointerdown', disarm, true) // Option+click, text selection
    window.addEventListener('wheel', disarm, { capture: true, passive: true })
    window.addEventListener('blur', onBlur)
    return () => {
      window.removeEventListener('keydown', onKeyDown, true)
      window.removeEventListener('keyup', onKeyUp, true)
      window.removeEventListener('pointerdown', disarm, true)
      window.removeEventListener('wheel', disarm, true)
      window.removeEventListener('blur', onBlur)
      disarm()
    }
  }, [])

  return mode
}
