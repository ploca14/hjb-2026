import { SegmentedControl, SegmentedControlItem } from '@ui-sdk/react/segmented-control'
import { useReducedMotion } from 'motion/react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { cn } from '../../lib/cn'
import { RollingNumber } from './RollingNumber'
import { Tooltip } from './Tooltip'

export type ChipOption<T extends string = string> = {
  value: T
  label: string
  count?: number
  /** What the chip keeps; a tooltip on hover and keyboard focus. It describes the chip, the label stays its name. */
  hint?: string
}

export type FilterChipsProps<T extends string> = {
  options: ChipOption<T>[]
  value?: T
  defaultValue?: T
  onValueChange?: (value: T) => void
  /** Accessible name of the chip row. */
  label?: string
  /**
   * Reserve a count on every chip. Defaults to on when any option has a count; chips whose count
   * is still unknown show a dash, so the row doesn't change width when the numbers arrive.
   */
  showCounts?: boolean
  /** Wrap onto more lines instead of scrolling sideways, so every chip (and the chosen one) is always in sight. */
  wrap?: boolean
  className?: string
}

// The chosen chip switches fill and label colour in the same frame, with no transition on either: a sliding pill
// would play while the page re-renders the filtered list, and a colour fade can leave a label briefly unreadable.
const chipClass = cn(
  'group relative inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-full border border-line-strong bg-surface px-3 text-small font-medium whitespace-nowrap text-ink select-none',
  'transition-[scale] duration-150 ease-out outline-none not-data-checked:hover:border-muted active:scale-[0.97] motion-reduce:transition-none',
  'focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-ink',
  'data-checked:border-action data-checked:bg-action data-checked:text-on-strong',
)

type Edges = { start: boolean; end: boolean }

/** Which ends of the scroll box hide more chips, for the edge fade. */
function useScrollEdges() {
  const ref = useRef<HTMLDivElement>(null)
  const [edges, setEdges] = useState<Edges>({ start: false, end: false })
  const measure = useCallback(() => {
    const el = ref.current
    if (!el) return
    const max = el.scrollWidth - el.clientWidth
    const start = el.scrollLeft > 1
    const end = el.scrollLeft < max - 1
    setEdges((e) => (e.start === start && e.end === end ? e : { start, end }))
  }, [])
  useEffect(() => {
    const el = ref.current
    if (!el) return
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    if (el.firstElementChild) ro.observe(el.firstElementChild)
    return () => ro.disconnect()
  }, [measure])
  return { ref, edges, measure }
}

const FADE = '24px'
const fadeMask = ({ start, end }: Edges) =>
  start || end
    ? `linear-gradient(to right, ${start ? 'transparent' : '#000'}, #000 ${FADE}, #000 calc(100% - ${FADE}), ${end ? 'transparent' : '#000'})`
    : undefined

/**
 * Single-select chip row: a radio group (UI SDK Segmented Control), so arrow keys move the choice.
 * The chosen chip is black (Figma FilterChip Active); a long row scrolls sideways with faded edges.
 */
export function FilterChips<T extends string>({
  options,
  value,
  defaultValue,
  onValueChange,
  label = 'Filtr',
  showCounts,
  wrap = false,
  className,
}: FilterChipsProps<T>) {
  const reduce = useReducedMotion()
  const [own, setOwn] = useState<T | undefined>(defaultValue)
  const current = value !== undefined ? value : own
  const counts = showCounts ?? options.some((o) => o.count != null)
  const { ref, edges, measure } = useScrollEdges()

  // Keep the chosen chip in view; only scroll the row itself, never the page (scrollIntoView would).
  const placed = useRef(false)
  useEffect(() => {
    const box = ref.current
    const chip = box?.querySelector<HTMLElement>('[data-slot="segmented-control-item"][data-checked]')
    if (!box || !chip) return
    const pad = 32
    const left = chip.getBoundingClientRect().left - box.getBoundingClientRect().left + box.scrollLeft
    const right = left + chip.offsetWidth
    let target: number | null = null
    if (left - pad < box.scrollLeft) target = left - pad
    else if (right + pad > box.scrollLeft + box.clientWidth) target = right + pad - box.clientWidth
    if (target != null) box.scrollTo({ left: Math.max(0, target), behavior: reduce || !placed.current ? 'auto' : 'smooth' })
    placed.current = true
  }, [current, ref, reduce])

  return (
    // Padding keeps the focus ring inside the scroll box, which would clip it.
    <div
      ref={ref}
      onScroll={measure}
      style={{ maskImage: fadeMask(edges), WebkitMaskImage: fadeMask(edges) }}
      className={cn('relative -m-1 max-w-[calc(100%+0.5rem)] min-w-0 p-1', !wrap && 'overflow-x-auto [scrollbar-width:none]', className)}
    >
      <SegmentedControl
        aria-label={label}
        value={value}
        defaultValue={defaultValue}
        onValueChange={(v) => {
          if (v == null) return
          setOwn(v as T)
          onValueChange?.(v as T)
        }}
        className={cn('flex gap-2', wrap ? 'flex-wrap' : 'w-max')}
      >
        {options.map((o) => {
          const content = (
            <>
              <span>{o.label}</span>
              {counts ? (
                <RollingNumber
                  value={o.count ?? '–'}
                  className={cn('min-w-[1ch] justify-center font-normal text-muted group-data-checked:text-on-strong/80', o.count == null && 'opacity-60')}
                />
              ) : null}
            </>
          )
          // With a hint the item is the tooltip's trigger (same element, so arrow keys and the radio name stay).
          return o.hint ? (
            <Tooltip key={o.value} type="description" content={o.hint} render={<SegmentedControlItem value={o.value} className={chipClass} />}>
              {content}
            </Tooltip>
          ) : (
            <SegmentedControlItem key={o.value} value={o.value} className={chipClass}>
              {content}
            </SegmentedControlItem>
          )
        })}
      </SegmentedControl>
    </div>
  )
}
