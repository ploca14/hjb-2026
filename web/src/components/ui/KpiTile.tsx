import { Toggle } from '@ui-sdk/react/toggle'
import { cn } from '../../lib/cn'

export type KpiTone = 'default' | 'warn' | 'brand'

export type KpiTileProps = {
  title: string
  value: number | string
  hint?: string
  tone?: KpiTone
  pressed?: boolean
  onPressedChange?: (pressed: boolean) => void
  className?: string
}

const tones: Record<KpiTone, string> = {
  default: 'border border-line bg-surface text-ink hover:border-line-strong data-pressed:border-ink data-pressed:ring-1 data-pressed:ring-ink',
  warn: 'border border-line bg-surface text-ink hover:border-line-strong data-pressed:border-ink data-pressed:ring-1 data-pressed:ring-ink',
  brand: 'border border-brand bg-brand text-on-strong data-pressed:ring-2 data-pressed:ring-ink data-pressed:ring-offset-2 data-pressed:ring-offset-canvas',
}

/** A KPI that filters when pressed. Its accessible name is exactly "<value> <title>". */
export function KpiTile({ title, value, hint, tone = 'default', pressed, onPressedChange, className }: KpiTileProps) {
  const brand = tone === 'brand'
  return (
    <Toggle
      aria-label={`${value} ${title}`}
      pressed={pressed}
      onPressedChange={onPressedChange ? (p) => onPressedChange(p) : undefined}
      className={cn(
        'flex min-w-0 cursor-pointer flex-col items-start gap-1 rounded-lg p-4 text-left select-none',
        'transition-[scale,border-color,box-shadow] duration-150 ease-out active:scale-[0.98] motion-reduce:transition-none motion-reduce:active:scale-100',
        'outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink',
        tones[tone],
        className,
      )}
    >
      <span className={cn('inline-flex items-center gap-1.5 text-small font-medium', brand ? 'text-on-strong' : 'text-ink-2')}>
        {tone === 'warn' ? <span aria-hidden className="size-2 shrink-0 rounded-full bg-warn" /> : null}
        {title}
      </span>
      <span className="text-display font-semibold tabular-nums">{value}</span>
      {hint ? <span className={cn('text-caption', brand ? 'text-on-strong/85' : 'text-muted')}>{hint}</span> : null}
    </Toggle>
  )
}
