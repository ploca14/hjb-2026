import { SegmentedControl, SegmentedControlItem } from '@ui-sdk/react/segmented-control'
import { cn } from '../../lib/cn'

export type ChipOption<T extends string = string> = { value: T; label: string; count?: number }

export type FilterChipsProps<T extends string> = {
  options: ChipOption<T>[]
  value?: T
  defaultValue?: T
  onValueChange?: (value: T) => void
  /** Accessible name of the chip row. */
  label?: string
  className?: string
}

/** Single-select chip row. A radio group (UI SDK Segmented Control without the indicator), so arrow keys move the choice. */
export function FilterChips<T extends string>({ options, value, defaultValue, onValueChange, label = 'Filtr', className }: FilterChipsProps<T>) {
  return (
    <SegmentedControl
      aria-label={label}
      value={value}
      defaultValue={defaultValue}
      onValueChange={onValueChange ? (v) => v != null && onValueChange(v as T) : undefined}
      className={cn(
        // Padding keeps the focus ring inside the scroll box, which would clip it.
        '-m-1 flex max-w-[calc(100%+0.5rem)] min-w-0 gap-1.5 overflow-x-auto p-1 [scrollbar-width:none]',
        className,
      )}
    >
      {options.map((o) => (
        <SegmentedControlItem
          key={o.value}
          value={o.value}
          className={cn(
            'group inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-full border border-line-strong bg-surface px-3 text-small font-medium whitespace-nowrap text-ink select-none',
            'transition-[scale,background-color,border-color,color] duration-150 ease-out outline-none hover:bg-subtle active:scale-[0.97]',
            'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink',
            'data-checked:border-ink data-checked:bg-ink data-checked:text-on-strong data-checked:hover:bg-ink motion-reduce:transition-none',
          )}
        >
          {o.label}
          {o.count != null ? (
            <span className="text-muted tabular-nums group-data-checked:text-on-strong/70">{o.count}</span>
          ) : null}
        </SegmentedControlItem>
      ))}
    </SegmentedControl>
  )
}
