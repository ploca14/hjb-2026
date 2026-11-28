import { SegmentedControl as UiSegmentedControl, SegmentedControlItem } from '@ui-sdk/react/segmented-control'
import type { LucideIcon } from 'lucide-react'
import { useState } from 'react'
import { cn } from '../../lib/cn'

export type SegmentOption<T extends string = string> = { value: T; label: string; icon?: LucideIcon; disabled?: boolean }

export type SegmentedControlProps<T extends string> = {
  options: SegmentOption<T>[]
  value?: T | null
  defaultValue?: T | null
  onValueChange?: (value: T) => void
  /** Accessible name of the group. */
  label: string
  name?: string
  disabled?: boolean
  /** Below the sm breakpoint, items with an icon show only the icon (the label stays as the accessible name). */
  iconOnlyOnMobile?: boolean
  /** `sm`: 36 px, for a page header or toolbar (Figma ViewSwitch). `lg`: 40 px, as tall as the page's buttons. */
  size?: 'sm' | 'md' | 'lg'
  /** `strong`: the chosen option is a black pill with white text, for the page's primary switch. */
  tone?: 'quiet' | 'strong'
  /**
   * `subtle`: a grey track (the view switch). `surface`: a white track, like a text field or a select, for a
   * toolbar of mixed controls; pair it with `tone="strong"`, since a white pill would vanish on it.
   */
  track?: 'subtle' | 'surface'
  className?: string
}

const sizes = {
  sm: { item: 'h-[30px] px-3 gap-1.5 text-small', icon: 16 },
  md: { item: 'h-8 px-3 gap-1.5 text-small', icon: 16 },
  lg: { item: 'h-[34px] px-4 gap-2 text-body', icon: 18 },
} as const

function Face({ icon: Icon, label, iconSize, iconOnlyOnMobile }: { icon?: LucideIcon; label: string; iconSize: number; iconOnlyOnMobile?: boolean }) {
  return (
    <>
      {Icon ? <Icon aria-hidden size={iconSize} className="shrink-0" /> : null}
      <span className={cn(Icon && iconOnlyOnMobile && 'max-sm:sr-only')}>{label}</span>
    </>
  )
}

/**
 * Equal-width options on a grey track. The chosen one is a pill that slides with a CSS transform, so it stays smooth
 * while the page is busy rendering what was chosen. The pill carries its own copy of the labels, shifted back by the
 * same amount, so the label colour changes exactly at the pill's edge instead of fading.
 */
export function SegmentedControl<T extends string>({
  options,
  value,
  defaultValue,
  onValueChange,
  label,
  name,
  disabled,
  iconOnlyOnMobile,
  size = 'md',
  tone = 'quiet',
  track = 'subtle',
  className,
}: SegmentedControlProps<T>) {
  const [own, setOwn] = useState<T | null | undefined>(defaultValue)
  const current = value !== undefined ? value : own
  // The pill moves to a pick at once, even when the owner applies it a frame later (ViewSwitch does, so the
  // transition starts before the new view's render blocks the main thread).
  const [picked, setPicked] = useState<{ value: T; over: T | null | undefined } | null>(null)
  const shown = picked && picked.over === current ? picked.value : current
  const index = options.findIndex((o) => o.value === shown)
  const n = options.length
  const { item, icon } = sizes[size]
  const slide = 'transition-transform duration-150 ease-(--ease-out) motion-reduce:transition-none'

  return (
    <UiSegmentedControl
      aria-label={label}
      value={value}
      defaultValue={defaultValue}
      onValueChange={(v) => {
        if (v == null) return
        setOwn(v as T)
        setPicked({ value: v as T, over: current })
        onValueChange?.(v as T)
      }}
      name={name}
      disabled={disabled}
      className={cn(
        // Same face as the view switch: a bordered track, so it doesn't vanish on the canvas (subtle = canvas grey).
        // Concentric corners: segment radius = track radius − border − padding (10 − 1 − 3 = 6 px).
        'relative isolate inline-grid auto-cols-fr grid-flow-col rounded-[10px] border border-line-strong p-[3px] data-disabled:opacity-45',
        track === 'surface' ? 'bg-surface' : 'bg-subtle',
        'outline-offset-2 outline-ink has-[:focus-visible]:outline-2',
        className,
      )}
    >
      {options.map(({ value: v, label: text, icon: Icon, disabled: itemDisabled }) => (
        <SegmentedControlItem
          key={v}
          value={v}
          disabled={itemDisabled}
          data-no-press={v === current ? '' : undefined}
          className={cn(
            'inline-flex cursor-pointer items-center justify-center rounded-[6px] font-medium whitespace-nowrap text-ink-2 select-none',
            track === 'surface' ? 'data-unchecked:hover:bg-subtle' : 'data-unchecked:hover:bg-surface/70',
            'data-checked:cursor-default',
            'transition-colors duration-150 ease-(--ease-out) outline-none hover:text-ink motion-reduce:transition-none',
            'data-disabled:cursor-not-allowed data-disabled:text-muted',
            item,
          )}
        >
          <Face icon={Icon} label={text} iconSize={icon} iconOnlyOnMobile={iconOnlyOnMobile} />
        </SegmentedControlItem>
      ))}
      <span
        aria-hidden
        className={cn(
          'pointer-events-none absolute inset-y-[3px] left-[3px] overflow-hidden rounded-[6px]',
          tone === 'strong' ? 'bg-action text-on-strong' : 'bg-surface text-ink shadow-[0_1px_3px_rgb(0_0_0/0.14)]',
          index < 0 && 'invisible',
          slide,
        )}
        style={{ width: `calc((100% - 6px) / ${n})`, transform: `translateX(${Math.max(index, 0) * 100}%)` }}
      >
        <span
          className={cn('absolute inset-y-0 left-0 grid auto-cols-fr grid-flow-col', slide)}
          style={{ width: `${n * 100}%`, transform: `translateX(${(-Math.max(index, 0) * 100) / n}%)` }}
        >
          {options.map(({ value: v, label: text, icon: Icon }) => (
            <span key={v} className={cn('inline-flex items-center justify-center font-medium whitespace-nowrap', item)}>
              <Face icon={Icon} label={text} iconSize={icon} iconOnlyOnMobile={iconOnlyOnMobile} />
            </span>
          ))}
        </span>
      </span>
    </UiSegmentedControl>
  )
}
