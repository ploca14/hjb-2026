import {
  SegmentedControl as UiSegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from '@ui-sdk/react/segmented-control'
import type { LucideIcon } from 'lucide-react'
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
  className?: string
}

export function SegmentedControl<T extends string>({
  options,
  value,
  defaultValue,
  onValueChange,
  label,
  name,
  disabled,
  iconOnlyOnMobile,
  className,
}: SegmentedControlProps<T>) {
  return (
    <UiSegmentedControl
      aria-label={label}
      value={value}
      defaultValue={defaultValue}
      onValueChange={onValueChange ? (v) => v != null && onValueChange(v as T) : undefined}
      name={name}
      disabled={disabled}
      className={cn('relative isolate inline-flex rounded-md bg-subtle p-[3px] data-disabled:opacity-45', className)}
    >
      <SegmentedControlIndicator
        className={cn(
          'absolute top-0 left-0 -z-10 rounded-[7px] bg-surface shadow-card',
          'h-(--segmented-control-indicator-height) w-(--segmented-control-indicator-width)',
          'translate-x-(--segmented-control-indicator-left) translate-y-(--segmented-control-indicator-top)',
          'transition-[translate,width] duration-200 ease-out data-[activation-direction=none]:transition-none motion-reduce:transition-none',
        )}
      />
      {options.map(({ value: v, label: text, icon: Icon, disabled: itemDisabled }) => (
        <SegmentedControlItem
          key={v}
          value={v}
          disabled={itemDisabled}
          className={cn(
            'inline-flex h-8 cursor-pointer items-center justify-center gap-1.5 rounded-[7px] px-3 text-small font-medium whitespace-nowrap text-ink-2 select-none',
            'transition-[color,scale] duration-150 ease-out outline-none hover:text-ink active:scale-[0.97] data-checked:text-ink',
            'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink',
            'data-disabled:cursor-not-allowed data-disabled:text-muted data-disabled:active:scale-100 motion-reduce:transition-none',
          )}
        >
          {Icon ? <Icon aria-hidden size={16} className="shrink-0" /> : null}
          <span className={cn(Icon && iconOnlyOnMobile && 'max-sm:sr-only')}>{text}</span>
        </SegmentedControlItem>
      ))}
    </UiSegmentedControl>
  )
}
