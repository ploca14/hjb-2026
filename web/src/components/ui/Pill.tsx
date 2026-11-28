import type { ReactNode } from 'react'
import { cn } from '../../lib/cn'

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

export function Pill({ tone = 'neutral', className, children }: { tone?: PillTone; className?: string; children: ReactNode }) {
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center gap-1.5 rounded-full py-1 pr-3 pl-2.5 text-small font-medium whitespace-nowrap text-ink',
        tones[tone].box,
        className,
      )}
    >
      <span aria-hidden className={cn('size-2 rounded-full', tones[tone].dot)} />
      {children}
    </span>
  )
}
