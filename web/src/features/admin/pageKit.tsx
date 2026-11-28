import { Checkbox as UiCheckbox, CheckboxIndicator } from '@ui-sdk/react/checkbox'
import { Toggle, ToggleGroup } from '@ui-sdk/react/toggle'
import { Check, Minus, type LucideIcon } from 'lucide-react'
import type { ComponentProps, ReactNode } from 'react'
import { Tooltip } from '../../components/ui/Tooltip'
import { cn } from '../../lib/cn'
import { errorText } from '../../ui/errors'

const bar = 'rounded-sm bg-subtle animate-pulse motion-reduce:animate-none'

export function TableSkeleton({ rows = 6, cols = 5, label = 'Načítám…' }: { rows?: number; cols?: number; label?: string }) {
  return (
    <div role="status" aria-label={label} className="overflow-hidden rounded-lg border border-line bg-surface shadow-card">
      <div className="flex h-10 items-center gap-6 border-b border-line px-3">
        {Array.from({ length: cols }, (_, i) => (
          <span key={i} className={cn(bar, 'h-2.5 w-16')} />
        ))}
      </div>
      {Array.from({ length: rows }, (_, r) => (
        <div key={r} className="flex h-11 items-center gap-6 border-b border-line px-3 last:border-b-0">
          {Array.from({ length: cols }, (_, c) => (
            <span key={c} className={cn(bar, 'h-3', c === 0 ? 'w-40' : c % 2 ? 'w-24' : 'w-20')} style={{ animationDelay: `${r * 60}ms` }} />
          ))}
        </div>
      ))}
    </div>
  )
}

export function BlockSkeleton({ className, label = 'Načítám…' }: { className?: string; label?: string }) {
  return <div role="status" aria-label={label} className={cn(bar, 'rounded-lg', className)} />
}

export function EmptyState({ icon: Icon, title, hint, className }: { icon?: LucideIcon; title: string; hint?: ReactNode; className?: string }) {
  return (
    <div className={cn('flex flex-col items-center gap-1.5 px-6 py-10 text-center', className)}>
      {Icon ? (
        <span className="mb-1 grid size-10 place-items-center rounded-full bg-subtle text-muted">
          <Icon aria-hidden size={20} />
        </span>
      ) : null}
      <p className="m-0 text-body font-medium text-ink">{title}</p>
      {hint ? <p className="m-0 max-w-md text-small text-muted">{hint}</p> : null}
    </div>
  )
}

export function ErrorNotice({ error, className }: { error: unknown; className?: string }) {
  return (
    <div role="alert" className={cn('flex items-start gap-2 rounded-md bg-warn-bg px-3 py-2.5 text-small text-ink', className)}>
      <span aria-hidden className="mt-1.5 size-2 shrink-0 rounded-full bg-warn" />
      {errorText(error)}
    </div>
  )
}

export function Card({ title, actions, className, children }: { title?: ReactNode; actions?: ReactNode; className?: string; children: ReactNode }) {
  return (
    <section className={cn('rounded-lg border border-line bg-surface p-5 shadow-card', className)}>
      {title || actions ? (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          {title ? <h2 className="m-0 text-h3 font-semibold text-ink">{title}</h2> : <span />}
          {actions}
        </div>
      ) : null}
      {children}
    </section>
  )
}

export function Checkbox({ className, ...props }: Omit<ComponentProps<typeof UiCheckbox>, 'className' | 'children'> & { className?: string }) {
  return (
    <UiCheckbox
      {...props}
      className={cn(
        'group/cb inline-grid size-[18px] shrink-0 cursor-pointer place-items-center rounded-[4px] border border-line-strong bg-surface text-on-strong align-middle',
        'transition-[background-color,border-color,scale] duration-150 ease-out outline-none hover:border-muted active:scale-[0.92]',
        'focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-ink',
        'data-checked:border-ink data-checked:bg-ink data-indeterminate:border-ink data-indeterminate:bg-ink',
        'data-disabled:cursor-not-allowed data-disabled:opacity-45 motion-reduce:transition-none',
        className,
      )}
    >
      <CheckboxIndicator className="grid place-items-center">
        <Check aria-hidden size={14} strokeWidth={3} className="group-data-indeterminate/cb:hidden" />
        <Minus aria-hidden size={14} strokeWidth={3} className="hidden group-data-indeterminate/cb:block" />
      </CheckboxIndicator>
    </UiCheckbox>
  )
}

export type ChipButton<T extends string> = {
  value: T
  label: string
  /** What the filter keeps; shown in a tooltip on hover and keyboard focus (describes the button, keeps its name). */
  hint?: string
}

const chipClass = cn(
  'inline-flex h-8 shrink-0 cursor-pointer items-center rounded-full border border-line-strong bg-surface px-3 text-small font-medium whitespace-nowrap text-ink select-none',
  'transition-[scale,background-color,border-color,color] duration-150 ease-out outline-none hover:bg-subtle active:scale-[0.97]',
  'focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-ink',
  'data-pressed:border-ink data-pressed:bg-ink data-pressed:text-on-strong data-pressed:hover:bg-ink motion-reduce:transition-none',
)

// Like FilterChips, but toggle buttons instead of radios: the demo e2e test presses these filters as buttons.
export function ChipButtons<T extends string>({
  options,
  value,
  onValueChange,
  label,
  className,
}: {
  options: ChipButton<T>[]
  value: T
  onValueChange: (value: T) => void
  label: string
  className?: string
}) {
  return (
    <ToggleGroup
      aria-label={label}
      value={[value]}
      deselectable={false}
      onValueChange={(next) => {
        const v = next[0]
        if (v) onValueChange(v as T)
      }}
      className={cn('-m-1 flex max-w-[calc(100%+0.5rem)] min-w-0 gap-1.5 overflow-x-auto p-1 [scrollbar-width:none]', className)}
    >
      {options.map((o) =>
        o.hint ? (
          <Tooltip key={o.value} type="description" content={o.hint} render={<Toggle value={o.value} className={chipClass} />}>
            {o.label}
          </Tooltip>
        ) : (
          <Toggle key={o.value} value={o.value} className={chipClass}>
            {o.label}
          </Toggle>
        ),
      )}
    </ToggleGroup>
  )
}
