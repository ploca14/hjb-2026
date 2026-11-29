import { Toggle } from '@ui-sdk/react/toggle'
import { cn } from '../../lib/cn'
import { RollingNumber } from './RollingNumber'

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
  // The one tile that needs action: a solid warn fill, the heaviest thing in the row (see warnIsStrong).
  warn: 'border border-warn bg-warn text-on-strong data-pressed:ring-2 data-pressed:ring-ink data-pressed:ring-offset-2 data-pressed:ring-offset-canvas',
  // A quiet accent for "starts soon": normal tile, a brand stripe on the left. Orange never alarms.
  brand: 'border border-line border-l-4 border-l-brand bg-surface text-ink hover:border-line-strong hover:border-l-brand data-pressed:border-ink data-pressed:border-l-brand data-pressed:ring-1 data-pressed:ring-ink',
}

/** Warn is a call to act: with nothing overdue (0, or still loading) the tile calms down to a normal one. */
export const warnIsStrong = (tone: KpiTone | undefined, value: number | string) => tone === 'warn' && typeof value === 'number' && value > 0

/** A KPI that filters when pressed. Its accessible name is exactly "<value> <title>". */
export function KpiTile({ title, value, hint, tone = 'default', pressed, onPressedChange, className }: KpiTileProps) {
  const strong = warnIsStrong(tone, value)
  const look = tone === 'warn' && !strong ? 'default' : tone
  return (
    <Toggle
      aria-label={`${value} ${title}`}
      pressed={pressed}
      onPressedChange={onPressedChange ? (p) => onPressedChange(p) : undefined}
      className={cn(
        'flex h-full min-w-0 cursor-pointer flex-col items-start gap-1 rounded-lg p-4 text-left select-none',
        // A large tile: 0.985 reads like the kit's 0.97 on a button without visibly shrinking the card.
        'transition-[scale,border-color,box-shadow,background-color] duration-150 ease-out active:scale-[0.985]',
        'motion-reduce:transition-[border-color,box-shadow,background-color] motion-reduce:active:scale-100',
        'outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-ink',
        tones[look],
        className,
      )}
    >
      <span className={cn('inline-flex items-center gap-1.5 text-small font-medium', strong ? 'text-on-strong' : 'text-ink-2')}>
        {tone === 'warn' ? <span aria-hidden className={cn('size-2 shrink-0 rounded-full', strong ? 'bg-on-strong' : 'bg-warn')} /> : null}
        {title}
      </span>
      <RollingNumber value={value} className="h-(--text-display--line-height) text-display font-semibold" />
      {hint ? <span className={cn('text-caption', strong ? 'text-on-strong/90' : 'text-muted')}>{hint}</span> : null}
    </Toggle>
  )
}
