import { CircleHelp } from 'lucide-react'
import type { ReactNode } from 'react'
import { cn } from '../../lib/cn'
import { Tooltip } from './Tooltip'

export type InfoHintProps = {
  /** What the hint explains; the button is named „Nápověda: {label}“. */
  label: string
  /** The explanation: a sentence or two, or a short list. Plain text only. */
  children: ReactNode
  side?: 'top' | 'right' | 'bottom' | 'left'
  align?: 'start' | 'center' | 'end'
  /** `onStrong` for a hint on a dark or orange surface. */
  tone?: 'default' | 'onStrong'
  /** Wider bubble for a list (e.g. every filter's rule). */
  wide?: boolean
  className?: string
}

/**
 * Small „?“ next to a label or header. Hover or keyboard focus shows the explanation, and a click or tap toggles it
 * (UI SDK toggleable tooltip), so it works on touch screens too. Presses don't reach a clickable parent
 * (a sortable header, a card).
 */
export function InfoHint({ label, children, side = 'top', align, tone = 'default', wide, className }: InfoHintProps) {
  return (
    <Tooltip
      toggleable
      interactive
      aria-label={`Nápověda: ${label}`}
      content={children}
      side={side}
      align={align}
      contentClassName={cn('py-2 leading-[18px]', wide ? 'max-w-80' : 'max-w-72')}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') e.stopPropagation()
      }}
      className={cn(
        'relative inline-grid size-4 shrink-0 cursor-help place-items-center rounded-full border-0 bg-transparent p-0 align-middle outline-none',
        // `scale` too, so the global 0.97 press eases instead of snapping.
        'transition-[color,scale] duration-150 ease-out focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-1',
        // Invisible 24 px hit area around the 16 px icon.
        'before:absolute before:-inset-1 before:content-[""]',
        tone === 'onStrong'
          ? 'text-on-strong/80 hover:text-on-strong focus-visible:outline-on-strong'
          : 'text-muted hover:text-ink focus-visible:outline-ink',
        className,
      )}
    >
      <CircleHelp aria-hidden size={14} strokeWidth={2} />
    </Tooltip>
  )
}
