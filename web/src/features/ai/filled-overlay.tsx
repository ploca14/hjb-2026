import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { createPortal, flushSync } from 'react-dom'
import { Sparkles, X } from 'lucide-react'
import { elementOf } from '@ui-sdk/react/observe'
import { Button } from '../../components/ui/Button'
import { Tooltip } from '../../components/ui/Tooltip'
import { cn } from '../../lib/cn'
import { visualBox } from './cursor'
import { filled, type FilledField } from './filled'
import { aboveModals, popoverReset } from './layer'

type Box = { left: number; top: number; width: number; height: number; radius: string }
type Shown = { field: FilledField; box: Box }
type Spot = { top: number; right: number }

/** How far around a field the pointer still counts as on it, so it can reach the × on the corner. */
const REACH = 12

const near = (b: Box, x: number, y: number) =>
  x >= b.left - REACH && x <= b.left + b.width + REACH && y >= b.top - REACH && y <= b.top + b.height + REACH

const CHIP_HEIGHT = 28
const CONTROL =
  'input, textarea, select, button, a, label, [role=button], [role=link], [role=radio], [role=radiogroup], [role=checkbox], [role=switch], [role=combobox], [role=listbox], [role=option], [role=tab], [role=textbox], [role=slider], [role=menuitem]'

/** Nothing readable or clickable under the point: no control, no text of its own (a form's empty corner). */
function blank(x: number, y: number) {
  const el = document.elementsFromPoint(x, y).find((e) => !e.closest('[data-filled-fields]'))
  if (!el || el.closest(CONTROL)) return false
  return !Array.from(el.childNodes).some((n) => n.nodeType === Node.TEXT_NODE && n.textContent?.trim())
}

/** Elements Tab stops on, in page order, without the overlay itself. */
const TABBABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type=hidden]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"]), [contenteditable=true]'

function tabbables(scope: ParentNode): HTMLElement[] {
  return Array.from(scope.querySelectorAll<HTMLElement>(TABBABLE)).filter(
    (el) => el.tabIndex >= 0 && !el.closest('[data-filled-fields], [inert]') && el.getClientRects().length > 0,
  )
}

/** Where Tab moves in the field's own form or dialog (the dialog keeps focus inside it). */
const scopeOf = (el: Element) => el.closest('[role=dialog]') ?? document.body

/** The id the field's description goes by, for its aria-describedby. */
const describedId = (field: FilledField) => `filled-${field.id.replace(/[^\w-]/g, '_')}`

function addToken(el: Element, attr: string, token: string) {
  const list = (el.getAttribute(attr) ?? '').split(/\s+/).filter(Boolean)
  if (!list.includes(token)) el.setAttribute(attr, [...list, token].join(' '))
}

function removeToken(el: Element, attr: string, token: string) {
  const list = (el.getAttribute(attr) ?? '').split(/\s+/).filter((t) => t && t !== token)
  if (list.length) el.setAttribute(attr, list.join(' '))
  else el.removeAttribute(attr)
}

/** The control in a field that takes focus: the field itself, or its input / trigger. */
function focusTarget(el: HTMLElement): HTMLElement {
  if (el.matches(TABBABLE)) return el
  return tabbables(el)[0] ?? el
}

/**
 * Where „Zrušit vyplněné asistentem“ goes, close to the fields so it reads as theirs: at the right end of the top
 * row of marked fields when that's free (beside a short field), else just above them, else below; never over a field,
 * a control or text.
 */
function chipSpot(shown: Shown[], width: number): Spot {
  const top = Math.min(...shown.map((s) => s.box.top))
  const bottom = Math.max(...shown.map((s) => s.box.top + s.box.height))
  const right = Math.max(...shown.map((s) => s.box.left + s.box.width))
  const first = shown.find((s) => s.box.top === top)!.box
  const candidates = [first.top + first.height / 2 - CHIP_HEIGHT / 2, top - CHIP_HEIGHT - 14, bottom + 14]
  const left = right - width
  const fits = (y: number) =>
    y >= 8 &&
    y + CHIP_HEIGHT <= window.innerHeight - 8 &&
    !shown.some((s) => s.box.left - REACH < right && s.box.left + s.box.width + REACH > left && s.box.top - REACH < y + CHIP_HEIGHT && s.box.top + s.box.height + REACH > y) &&
    [left + 4, left + width / 2, right - 4].every((x) => [y + 4, y + CHIP_HEIGHT - 4].every((py) => blank(x, py)))
  const y = candidates.find(fits) ?? Math.max(8, candidates[1])
  return { top: y, right: Math.max(8, window.innerWidth - right) }
}

/**
 * Marks every field the agent filled and nobody saved: a soft outline in the cursor's colour and a small sparkle on
 * the corner. Hovering or focusing a field turns its sparkle into a × that puts back just that field; the chip
 * „Zrušit vyplněné asistentem (n)“ next to the fields puts back all of them and, while hovered, lights them all up.
 * Drawn over the page like the agent's cursor ring, so no form component knows about it.
 *
 * Keyboard: the × of a marked field is the next Tab stop after the field, and the chip comes right after the ×
 * of the last marked field (then Tab goes on to whatever follows that field); Shift+Tab walks back the same way.
 * Each marked field is described as „Vyplnil asistent“ for screen readers, with how to reach its ×.
 */
export function FilledFields() {
  const fields = useSyncExternalStore(filled.subscribe, filled.list)
  const [shown, setShown] = useState<Shown[]>([])
  const [hovered, setHovered] = useState<string | null>(null)
  const [focused, setFocused] = useState<string | null>(null)
  const [all, setAll] = useState(false)
  const [spot, setSpot] = useState<Spot | null>(null)
  const chipRef = useRef<HTMLDivElement>(null)

  // Follow each field every frame (scrolling, a dialog opening, a re-render); a field that left the page is dropped.
  useEffect(() => {
    if (!fields.length) {
      setShown([])
      return
    }
    let frame = 0
    let last = ''
    const tick = () => {
      const next: Shown[] = []
      for (const field of fields) {
        const el = elementOf(field.ref) as HTMLElement | null
        if (!el?.isConnected) {
          filled.drop(field.id)
          continue
        }
        const target = visualBox(el)
        const r = target.getBoundingClientRect()
        if (!r.width || !r.height) continue
        next.push({ field, box: { left: r.left, top: r.top, width: r.width, height: r.height, radius: getComputedStyle(target).borderRadius } })
      }
      const key = JSON.stringify(next.map((s) => [s.field.id, s.box]))
      if (key !== last) {
        last = key
        setShown(next)
        // Only when something moved: finding a free spot reads the page under it.
        setSpot(next.length ? chipSpot(next, chipRef.current?.offsetWidth ?? 250) : null)
      }
      frame = requestAnimationFrame(tick)
    }
    tick()
    return () => cancelAnimationFrame(frame)
  }, [fields])

  // The overlay lets the pointer through to the form, so hover is worked out from where the pointer is.
  useEffect(() => {
    if (!shown.length) return
    const onMove = (e: PointerEvent) => setHovered(shown.find((s) => near(s.box, e.clientX, e.clientY))?.field.id ?? null)
    const onFocus = (e: FocusEvent) => {
      const t = e.target as Element | null
      // On the × itself it stays shown; on the chip or anywhere else only a field's own focus shows one.
      const own = t?.closest<HTMLElement>('[data-undo-for]')?.dataset.undoFor
      setFocused(own ?? shown.find((s) => t && elementOf(s.field.ref)?.contains(t))?.field.id ?? null)
    }
    window.addEventListener('pointermove', onMove, { passive: true })
    document.addEventListener('focusin', onFocus)
    return () => {
      window.removeEventListener('pointermove', onMove)
      document.removeEventListener('focusin', onFocus)
    }
  }, [shown])

  // Tab order: field → its × → (after the last marked field) the chip → what follows the field. Both overlay buttons
  // live outside the form, so Tab is steered here instead of left to the page order.
  useEffect(() => {
    if (!shown.length) return
    const fieldEl = (s: Shown) => elementOf(s.field.ref) as HTMLElement | null
    const order = shown
      .filter((s) => fieldEl(s))
      .sort((a, b) => (fieldEl(a)!.compareDocumentPosition(fieldEl(b)!) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1))
    const last = order[order.length - 1]
    const undoButton = (id: string) => document.querySelector<HTMLElement>(`[data-undo-for="${CSS.escape(id)}"]`)
    const focusUndo = (id: string) => {
      flushSync(() => setFocused(id))
      undoButton(id)?.focus()
    }
    const focusChip = () => chipRef.current?.querySelector<HTMLElement>('button')?.focus()
    /** The first Tab stop after the field, outside it. */
    const after = (s: Shown) => {
      const el = fieldEl(s)
      if (!el) return null
      return tabbables(scopeOf(el)).find((t) => !el.contains(t) && el.compareDocumentPosition(t) & Node.DOCUMENT_POSITION_FOLLOWING) ?? null
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Tab' || e.altKey || e.ctrlKey || e.metaKey) return
      const t = e.target as HTMLElement | null
      if (!t) return
      const go = (to: (() => void) | null) => {
        if (!to) return
        e.preventDefault()
        e.stopPropagation()
        to()
      }
      const undoFor = t.closest<HTMLElement>('[data-undo-for]')?.dataset.undoFor
      const onChip = !!chipRef.current?.contains(t)
      if (undoFor) {
        const s = order.find((x) => x.field.id === undoFor)
        if (!s) return
        if (e.shiftKey) return go(() => focusTarget(fieldEl(s)!).focus())
        if (s === last) return go(focusChip)
        const next = after(s)
        return go(next ? () => next.focus() : null)
      }
      if (onChip) {
        if (e.shiftKey) return go(() => focusUndo(last.field.id))
        const next = after(last)
        return go(next ? () => next.focus() : null)
      }
      if (t.closest('[data-filled-fields]')) return
      const scope = scopeOf(t)
      const stops = tabbables(scope)
      const i = stops.indexOf(t)
      if (i < 0) return
      if (!e.shiftKey) {
        // Leaving a marked field forward (from its last Tab stop): its × first.
        const s = order.find((x) => fieldEl(x)?.contains(t))
        if (s && !fieldEl(s)!.contains(stops[i + 1] ?? null)) go(() => focusUndo(s.field.id))
        return
      }
      // Coming back into a marked field from what follows it: the chip (last field) or its × first.
      const prev = stops[i - 1]
      const s = prev && order.find((x) => fieldEl(x)?.contains(prev) && !fieldEl(x)!.contains(t))
      if (s) go(s === last ? focusChip : () => focusUndo(s.field.id))
    }
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  }, [shown])

  // Screen readers hear „Vyplnil asistent“ on a marked field (its description points into the overlay).
  useEffect(() => {
    const marked = shown.flatMap((s) => {
      const el = elementOf(s.field.ref) as HTMLElement | null
      return el ? [[focusTarget(el), describedId(s.field)] as const] : []
    })
    for (const [el, id] of marked) addToken(el, 'aria-describedby', id)
    return () => {
      for (const [el, id] of marked) removeToken(el, 'aria-describedby', id)
    }
  }, [shown])

  if (!shown.length) return null

  return createPortal(
    <div ref={aboveModals} data-agent-hidden data-filled-fields className={cn(popoverReset, 'pointer-events-none fixed inset-0 z-[60]')}>
      {shown.map(({ field, box }) => {
        const open = hovered === field.id || focused === field.id
        return (
          <div
            key={field.id}
            data-filled-field={field.label}
            className={cn(
              'absolute outline-offset-2 transition-[outline-color,background-color] duration-150 motion-reduce:transition-none',
              all
                ? 'bg-action/[0.07] outline-2 outline-solid outline-action shadow-[0_0_0_6px_rgb(0_0_0/0.08)]'
                : 'bg-action/[0.025] outline-[1.5px] outline-dashed outline-action/55',
              open && !all && 'outline-solid outline-action/80',
            )}
            style={{ left: box.left, top: box.top, width: box.width, height: box.height, borderRadius: box.radius }}
          >
            {open ? (
              <Tooltip
                interactive
                data-undo-for={field.id}
                content="Vrátit původní hodnotu"
                aria-label={`Vrátit původní hodnotu: ${field.label}`}
                onClick={(e) => {
                  // From the keyboard, focus goes back to the field instead of falling to the page.
                  const back = e.currentTarget === document.activeElement ? (elementOf(field.ref) as HTMLElement | null) : null
                  void filled.undo(field.id).then(() => back?.isConnected && focusTarget(back).focus())
                }}
                className="pointer-events-auto absolute -top-3 -right-3 grid size-6 ring-2 ring-surface cursor-pointer place-items-center rounded-full bg-action text-on-strong shadow-pop outline-none transition-[scale] duration-150 hover:scale-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-solid focus-visible:outline-ink active:scale-95 motion-reduce:transition-none"
              >
                <X size={13} strokeWidth={2.5} aria-hidden />
              </Tooltip>
            ) : (
              <span aria-hidden className="absolute -top-2.5 -right-2.5 grid size-[18px] place-items-center rounded-full bg-action text-on-strong ring-2 ring-surface">
                <Sparkles size={10} strokeWidth={2.25} />
              </span>
            )}
            <span id={describedId(field)} className="sr-only">
              Vyplnil asistent. Tabulátorem přejdete na tlačítko Vrátit původní hodnotu.
            </span>
          </div>
        )
      })}
      <div ref={chipRef} className="pointer-events-auto absolute" style={{ top: spot?.top ?? -100, right: spot?.right ?? 8 }}>
        <Button
          size="sm"
          icon={Sparkles}
          onClick={(e) => {
            // The chip goes away with the fields, so it never hears the pointer leave.
            setAll(false)
            // From the keyboard, focus goes back to the first field that's still there.
            const back = e.currentTarget === document.activeElement ? shown.map((s) => elementOf(s.field.ref) as HTMLElement | null) : []
            return filled.undoAll().then(() => {
              const el = back.find((b) => b?.isConnected)
              if (el) focusTarget(el).focus()
            })
          }}
          onPointerEnter={() => setAll(true)}
          onPointerLeave={() => setAll(false)}
          onFocus={() => setAll(true)}
          onBlur={() => setAll(false)}
          // The kit's focus ring sets only width and colour; `outline-none` left the style at none.
          className="h-7 rounded-full px-2.5 shadow-pop focus-visible:outline-solid"
        >
          Zrušit vyplněné asistentem ({fields.length})
        </Button>
      </div>
    </div>,
    document.body,
  )
}
