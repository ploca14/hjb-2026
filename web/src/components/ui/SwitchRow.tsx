import { Switch, SwitchThumb } from '@ui-sdk/react/switch'
import type { ReactNode } from 'react'
import { cn } from '../../lib/cn'

/** A labelled on/off switch with a one-line hint under the label (Číselníky, kurz). */
export function SwitchRow({
  checked,
  onCheckedChange,
  label,
  hint,
  disabled,
  besideField,
  className,
}: {
  checked: boolean
  onCheckedChange: (value: boolean) => void
  label: string
  hint: ReactNode
  disabled?: boolean
  /** Next to a labelled field: drops to the field's input row. */
  besideField?: boolean
  className?: string
}) {
  return (
    <label
      className={cn(
        'flex items-start gap-3 self-start text-body',
        disabled ? 'cursor-not-allowed' : 'cursor-pointer',
        besideField && 'sm:pt-[26px]',
        className,
      )}
    >
      <Switch
        checked={checked}
        onCheckedChange={onCheckedChange}
        disabled={disabled}
        className="relative inline-flex h-6 w-10 shrink-0 cursor-pointer items-center rounded-full bg-line-strong p-0.5 transition-colors duration-150 ease-out outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-ink data-checked:bg-ink data-disabled:cursor-not-allowed data-disabled:opacity-50 motion-reduce:transition-none"
      >
        <SwitchThumb className="block size-5 rounded-full bg-surface shadow-card transition-[translate] duration-150 ease-out data-checked:translate-x-4 motion-reduce:transition-none" />
      </Switch>
      <span className="flex flex-col gap-0.5">
        <span className={cn('font-medium', disabled ? 'text-muted' : 'text-ink')}>{label}</span>
        <span className="text-caption text-muted">{hint}</span>
      </span>
    </label>
  )
}
