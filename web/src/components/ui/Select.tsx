import {
  Select as UiSelect,
  SelectContent,
  SelectItem,
  SelectItemIndicator,
  SelectTrigger,
  SelectValue,
} from '@ui-sdk/react/select'
import { Check, ChevronDown } from 'lucide-react'
import { cn } from '../../lib/cn'

export type SelectOption<T extends string = string> = { value: T; label: string; disabled?: boolean }

export type SelectProps<T extends string> = {
  options: SelectOption<T>[]
  value?: T | null
  defaultValue?: T | null
  onValueChange?: (value: T | null) => void
  /** Accessible name of the trigger. Leave it out inside a Field, whose FieldLabel names it. */
  label?: string
  placeholder?: string
  name?: string
  disabled?: boolean
  required?: boolean
  size?: 'sm' | 'md'
  className?: string
}

export function Select<T extends string>({
  options,
  value,
  defaultValue,
  onValueChange,
  label,
  placeholder,
  name,
  disabled,
  required,
  size = 'sm',
  className,
}: SelectProps<T>) {
  return (
    <UiSelect
      items={options}
      value={value}
      defaultValue={defaultValue}
      onValueChange={onValueChange ? (v) => onValueChange((v as T | null) ?? null) : undefined}
      placeholder={placeholder}
      name={name}
      disabled={disabled}
      required={required}
    >
      <SelectTrigger
        aria-label={label}
        className={cn(
          'group inline-flex min-w-0 cursor-pointer items-center justify-between gap-2 rounded-md border border-line-strong bg-surface pr-2 pl-3 text-body text-ink',
          'transition-[border-color,box-shadow] duration-150 ease-out outline-none hover:border-muted',
          'focus-visible:border-ink focus-visible:ring-1 focus-visible:ring-ink data-open:border-ink',
          'data-disabled:cursor-not-allowed data-disabled:opacity-45 aria-invalid:border-warn',
          size === 'sm' ? 'h-9' : 'h-10',
          className,
        )}
      >
        <SelectValue className="truncate data-placeholder:text-muted" />
        <ChevronDown
          aria-hidden
          size={16}
          className="shrink-0 text-muted transition-[rotate] duration-200 ease-out group-data-open:rotate-180 motion-reduce:transition-none"
        />
      </SelectTrigger>
      <SelectContent
        sideOffset={4}
        align="start"
        className={cn(
          'm-0 max-h-[min(320px,var(--available-height))] min-w-(--anchor-width) overflow-y-auto rounded-md border border-line bg-surface p-1 text-ink shadow-pop',
          'origin-(--transform-origin) transition-[opacity,scale] duration-150 ease-out',
          'data-starting-style:scale-95 data-starting-style:opacity-0 data-ending-style:scale-95 data-ending-style:opacity-0 data-ending-style:duration-100',
          'motion-reduce:transition-opacity',
        )}
      >
        {options.map((o) => (
          <SelectItem
            key={o.value}
            value={o.value}
            disabled={o.disabled}
            className="flex h-8 cursor-pointer items-center gap-3 rounded-sm pr-2 pl-2.5 text-body whitespace-nowrap outline-none data-disabled:cursor-not-allowed data-disabled:opacity-45 data-highlighted:bg-subtle data-selected:font-medium"
          >
            {o.label}
            <SelectItemIndicator className="ml-auto inline-flex">
              <Check aria-hidden size={16} />
            </SelectItemIndicator>
          </SelectItem>
        ))}
      </SelectContent>
    </UiSelect>
  )
}
