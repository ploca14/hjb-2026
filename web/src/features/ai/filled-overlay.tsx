import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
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
      const t = e.target as Node | null
      setFocused(shown.find((s) => t && elementOf(s.field.ref)?.contains(t))?.field.id ?? null)
    }
    window.addEventListener('pointermove', onMove, { passive: true })
    document.addEventListener('focusin', onFocus)
    return () => {
      window.removeEventListener('pointermove', onMove)
      document.removeEventListener('focusin', onFocus)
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
                content="Vrátit původní hodnotu"
                aria-label={`Vrátit původní hodnotu: ${field.label}`}
                onClick={() => void filled.undo(field.id)}
                className="pointer-events-auto absolute -top-3 -right-3 grid size-6 ring-2 ring-surface cursor-pointer place-items-center rounded-full bg-action text-on-strong shadow-pop outline-none transition-[scale] duration-150 hover:scale-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink active:scale-95 motion-reduce:transition-none"
              >
                <X size={13} strokeWidth={2.5} aria-hidden />
              </Tooltip>
            ) : (
              <span aria-hidden className="absolute -top-2.5 -right-2.5 grid size-[18px] place-items-center rounded-full bg-action text-on-strong ring-2 ring-surface">
                <Sparkles size={10} strokeWidth={2.25} />
              </span>
            )}
          </div>
        )
      })}
      <div ref={chipRef} className="pointer-events-auto absolute" style={{ top: spot?.top ?? -100, right: spot?.right ?? 8 }}>
        <Button
          size="sm"
          icon={Sparkles}
          onClick={() => {
            // The chip goes away with the fields, so it never hears the pointer leave.
            setAll(false)
            return filled.undoAll()
          }}
          onPointerEnter={() => setAll(true)}
          onPointerLeave={() => setAll(false)}
          onFocus={() => setAll(true)}
          onBlur={() => setAll(false)}
          className="h-7 rounded-full px-2.5 shadow-pop"
        >
          Zrušit vyplněné asistentem ({fields.length})
        </Button>
      </div>
    </div>,
    document.body,
  )
}
