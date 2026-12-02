import { Toast, ToastAction, ToastClose, ToastDescription, ToastRegion, ToastTitle, toast as uiToast } from '@ui-sdk/react/toast'
import { X } from 'lucide-react'
import { cn } from '../../lib/cn'
import { focusRing, pressable } from './Button'

export type ToastTone = 'neutral' | 'ok' | 'warn'

export type ToastInput = {
  title: string
  description?: string
  tone?: ToastTone
  /** ms; Infinity keeps it until dismissed. Default 5 s. */
  duration?: number
  /** One button, like „Vrátit“ after a reversible change. A returned Promise keeps the toast open until it settles. */
  action?: { label: string; onAction: () => unknown }
}

/** Shows a toast from anywhere (event handlers, mutation callbacks). Needs one mounted <Toaster />. Returns its id. */
export function toast({ title, description, tone = 'neutral', duration, action }: ToastInput): string {
  const options = { description, duration, action: action && { label: action.label, onAction: () => action.onAction() } }
  if (tone === 'ok') return uiToast.success(title, options)
  if (tone === 'warn') return uiToast.warning(title, options)
  return uiToast(title, options)
}

toast.dismiss = (id?: string) => uiToast.dismiss(id)

const failed = (type?: string) => type === 'warning' || type === 'error'

/**
 * Keeps the toast region the topmost layer. UI SDK already puts it in the top layer and raises it above every popup
 * that opens, but other persistent layers (anything bound with `bindPersistentLayer`, such as something docked at the
 * bottom) are raised with it and can end up above it. So whenever any other popup opens, the region is shown again,
 * last; a popup in the top layer stacks by the order it was shown, not by z-index.
 */
function keepOnTop(el: HTMLElement | null) {
  if (!el) return
  const raise = () => {
    if (!el.isConnected || !el.matches(':popover-open')) return
    const focused = document.activeElement
    try {
      el.hidePopover()
      el.showPopover()
    } catch {
      return
    }
    // Hiding the region drops focus that was inside it (on „Zpět“); put it back.
    if (focused instanceof HTMLElement && focused !== document.activeElement && focused.isConnected) focused.focus({ preventScroll: true })
  }
  const onToggle = (e: Event) => {
    const t = e.target
    if ((e as ToggleEvent).newState === 'open' && t instanceof Node && !el.contains(t)) raise()
  }
  document.addEventListener('toggle', onToggle, true)
  return () => document.removeEventListener('toggle', onToggle, true)
}

/**
 * Bottom-right toast stack: one short line (the title; a success's description only for screen readers), an optional
 * link-style action („Zpět“) and a close button, only as wide as it needs. Newest in front, the rest peek out and fan
 * out on hover, above every other layer (keepOnTop). Mount once.
 */
export function Toaster() {
  return (
    <ToastRegion
      ref={keepOnTop}
      side="bottom"
      align="end"
      aria-label="Oznámení"
      className={cn(
        'fixed inset-auto right-0 bottom-[var(--overlay-bottom-reserve,0px)] z-60 m-4 w-[400px] max-w-[calc(100vw-2rem)] overflow-visible border-0 bg-transparent p-0',
        'h-(--toast-front-height) data-expanded:h-[calc(var(--toast-stack-height)+(var(--toast-count)-1)*8px)]',
        '[&>[data-slot=toast-list]]:m-0 [&>[data-slot=toast-list]]:list-none [&>[data-slot=toast-list]]:p-0',
      )}
    >
      {(t) => (
        <Toast
          className={cn(
            'absolute right-0 bottom-0 left-auto z-[calc(100-var(--toast-index))] h-(--toast-height) w-max max-w-full overflow-hidden select-none',
            'flex items-center gap-3 rounded-md border border-line bg-surface py-2 pr-1.5 pl-4 text-body text-ink shadow-pop',
            // Stack: peek the toasts behind by 10px each, scaled down; expanded they line up with a gap.
            '[--y:calc(var(--toast-index)*-10px)] [scale:calc(1-var(--toast-index)*0.05)]',
            '[translate:var(--toast-swipe-x,0px)_calc(var(--y)+var(--toast-swipe-y,0px))]',
            'not-data-front:not-data-expanded:h-(--toast-front-height)',
            'data-expanded:[--y:calc(-1*(var(--toast-offset)+var(--toast-index)*8px))] data-expanded:[scale:1]',
            'transition-[translate,scale,opacity,height] duration-[400ms] ease-out',
            'data-starting-style:transition-none data-starting-style:opacity-0 data-starting-style:data-front:[--y:100%]',
            // Exit mirrors the entry: the front toast drops back below the edge; a swiped toast keeps going the way it was thrown.
            'data-ending-style:opacity-0 data-ending-style:duration-200 data-ending-style:data-front:not-data-swipe-direction:[--y:100%] data-swiping:transition-none',
            'data-[swipe-direction=right]:[translate:calc(var(--toast-swipe-x,0px)+100%)_calc(var(--y)+var(--toast-swipe-y,0px))]',
            'data-[swipe-direction=down]:[translate:var(--toast-swipe-x,0px)_calc(var(--y)+var(--toast-swipe-y,0px)+100%)]',
            'motion-reduce:transition-opacity',
          )}
        >
          <div className="flex min-w-0 flex-1 flex-col">
            <ToastTitle className="m-0 truncate" />
            {/* A success shows only its short title (the detail is still announced); a failure also says why. */}
            {t.description ? <ToastDescription className={failed(t.type) ? 'm-0 text-small text-muted' : 'sr-only'} /> : null}
          </div>
          {t.action && (
            <ToastAction
              className={cn(
                'shrink-0 cursor-pointer rounded-sm px-1.5 py-0.5 font-medium text-ink underline underline-offset-2 hover:no-underline data-pending:cursor-progress',
                focusRing,
                pressable,
              )}
            />
          )}
          <ToastClose
            aria-label="Zavřít"
            className={cn('grid size-7 shrink-0 cursor-pointer place-items-center rounded-sm text-muted hover:bg-subtle hover:text-ink', focusRing, pressable)}
          >
            <X aria-hidden size={16} />
          </ToastClose>
        </Toast>
      )}
    </ToastRegion>
  )
}
