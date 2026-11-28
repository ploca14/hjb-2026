import {
  Select as UiSelect,
  SelectContent,
  SelectItem,
  SelectItemIndicator,
  SelectTrigger,
  SelectValue,
} from '@ui-sdk/react/select'
import { Check, ChevronDown } from 'lucide-react'
import type { ReactNode } from 'react'
import { cn } from '../../lib/cn'

export type SelectOption<T extends string = string> = {
  value: T
  label: string
  disabled?: boolean
  /** Muted text at the end of the item in the list (a count, a unit); the trigger shows only the label. */
  detail?: string
  /**
   * A colour dot before the label, in the list and in the trigger (a CSS colour, e.g. `var(--color-info)`), for a
   * category the option belongs to. Decorative: the label, detail or field description must name the category too.
   */
  swatch?: string
}

function Swatch({ color }: { color: string }) {
  return <span aria-hidden className="size-2.5 shrink-0 rounded-full" style={{ background: color }} />
}

export type SelectProps<T extends string> = {
  options: SelectOption<T>[]
  value?: T | null
  defaultValue?: T | null
  /** `details.cancel()` keeps the current value, e.g. while a confirm dialog decides. */
  onValueChange?: (value: T | null, details: { cancel: () => void }) => void
  /** Accessible name of the trigger. Leave it out inside a Field, whose FieldLabel names it. */
  label?: string
  placeholder?: string
  name?: string
  disabled?: boolean
  required?: boolean
  size?: 'sm' | 'md'
  /**
   * A short muted name inside the trigger, before the value („Ukazatel  Ozařovaní pacienti“), for a toolbar where a
   * separate label above the control would not fit. Decorative: `label` stays the accessible name.
   */
  prefix?: ReactNode
  className?: string
  /** UI SDK mark: the select saves on change, so the AI assistant asks the person first (AGENTS.md § Conventions). */
  'data-agent-confirm'?: string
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
  prefix,
  className,
  'data-agent-confirm': agentConfirm,
}: SelectProps<T>) {
  const selectedSwatch = value != null ? options.find((o) => o.value === value)?.swatch : undefined
  return (
    <UiSelect
      items={options.map(({ value: v, label: l, disabled: d }) => ({ value: v, label: l, disabled: d }))}
      value={value}
      defaultValue={defaultValue}
      onValueChange={onValueChange ? (v, details) => onValueChange((v as T | null) ?? null, details) : undefined}
      placeholder={placeholder}
      name={name}
      disabled={disabled}
      required={required}
    >
      <SelectTrigger
        aria-label={label}
        data-agent-confirm={agentConfirm}
        className={cn(
          'group inline-flex min-w-0 cursor-pointer items-center justify-between gap-2 rounded-md border border-line-strong bg-surface pr-2 pl-3 text-body text-ink',
          'transition-[scale,border-color,box-shadow] duration-150 ease-out outline-none hover:border-muted active:scale-[0.97] motion-reduce:transition-none motion-reduce:active:scale-100',
          'focus-visible:border-ink focus-visible:ring-1 focus-visible:ring-ink data-open:border-ink',
          'data-disabled:cursor-not-allowed data-disabled:opacity-45 data-disabled:active:scale-100 aria-invalid:border-warn',
          size === 'sm' ? 'h-9' : 'h-10',
          className,
        )}
      >
        {prefix ? (
          <span aria-hidden className="shrink-0 text-muted">
            {prefix}
          </span>
        ) : null}
        {selectedSwatch ? <Swatch color={selectedSwatch} /> : null}
        {/* Every label sits in the same grid cell, so the trigger is as wide as the longest option and never resizes on a change. */}
        <span className="grid min-w-0 flex-1 text-left">
          <SelectValue className="col-start-1 row-start-1 truncate data-placeholder:text-muted" />
          {[{ value: ' placeholder', label: placeholder }, ...options].map((o) =>
            o.label ? (
              <span key={o.value} aria-hidden className="invisible col-start-1 row-start-1 h-0 truncate">
                {o.label}
              </span>
            ) : null,
          )}
        </span>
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
            {o.swatch ? (
              <span className="inline-flex items-center gap-2">
                <Swatch color={o.swatch} />
                {o.label}
              </span>
            ) : (
              o.label
            )}
            {o.detail ? (
              <>
                {/* The check gets a fixed slot, so the details line up whether or not the item is chosen. */}
                <span className="ml-auto pl-3 text-small text-muted tabular-nums">{o.detail}</span>
                <span className="inline-flex w-4 shrink-0">
                  <SelectItemIndicator className="inline-flex">
                    <Check aria-hidden size={16} />
                  </SelectItemIndicator>
                </span>
              </>
            ) : (
              <SelectItemIndicator className="ml-auto inline-flex">
                <Check aria-hidden size={16} />
              </SelectItemIndicator>
            )}
          </SelectItem>
        ))}
      </SelectContent>
    </UiSelect>
  )
}
