import type { ReactNode } from 'react'
import { cn } from '../../lib/cn'
import { Tooltip } from './Tooltip'

/** Figma "Pill". Text stays ink; the tone colours only the dot and the fill. */
export type PillTone = 'neutral' | 'info' | 'ok' | 'outline' | 'warn' | 'caution' | 'data' | 'brand'

const tones: Record<PillTone, { box: string; dot: string }> = {
  neutral: { box: 'bg-subtle', dot: 'bg-line-strong' },
  info: { box: 'bg-info-bg', dot: 'bg-info' },
  ok: { box: 'bg-ok-bg', dot: 'bg-ok' },
  outline: { box: 'bg-surface ring-1 ring-inset ring-line', dot: 'bg-line-strong' },
  warn: { box: 'bg-warn-bg', dot: 'bg-warn' },
  caution: { box: 'bg-caution-bg', dot: 'bg-caution' },
  data: { box: 'bg-subtle', dot: 'bg-ink' },
  brand: { box: 'bg-brand-bg', dot: 'bg-brand' },
}

export function Pill({
  tone = 'neutral',
  hint,
  className,
  children,
}: {
  tone?: PillTone
  /** Explanation shown in a tooltip on hover (what the state means, what to do). */
  hint?: ReactNode
  className?: string
  children: ReactNode
}) {
  const look = cn(
    'inline-flex shrink-0 items-center gap-1.5 rounded-full py-1 pr-3 pl-2.5 text-small font-medium whitespace-nowrap text-ink',
    tones[tone].box,
    className,
  )
  const inner = (
    <>
      <span aria-hidden className={cn('size-2 shrink-0 rounded-full', tones[tone].dot)} />
      {children}
    </>
  )
  return hint ? (
    <Tooltip content={hint} className={cn(look, 'cursor-help')}>
      {inner}
    </Tooltip>
  ) : (
    <span className={look}>{inner}</span>
  )
}
