import { Check, CircleAlert, CircleCheck, CircleDot, CircleHelp, Info, TriangleAlert, type LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { cn } from '../../lib/cn'

/** Figma SeverityBadge: a state is always an icon plus a word, so it reads in black-and-white print too. */
export type BadgeTone = 'ok' | 'info' | 'caution' | 'warn' | 'brand' | 'missing' | 'none'

const look: Record<BadgeTone, { icon: LucideIcon; box: string; mark: string }> = {
  ok: { icon: CircleCheck, box: 'border-ok/50 bg-ok-bg', mark: 'text-ok' },
  info: { icon: Info, box: 'border-info/40 bg-info-bg', mark: 'text-info' },
  caution: { icon: TriangleAlert, box: 'border-caution bg-caution-bg', mark: 'text-ink' },
  warn: { icon: CircleAlert, box: 'border-warn/50 bg-warn-bg', mark: 'text-warn' },
  brand: { icon: CircleDot, box: 'border-brand/40 bg-brand-bg', mark: 'text-brand' },
  missing: { icon: CircleHelp, box: 'border-dashed border-line-strong bg-surface text-muted', mark: 'text-muted' },
  none: { icon: Check, box: 'border-line bg-surface text-ink-2', mark: 'text-ink-2' },
}

export function Badge({ tone, icon, children, className }: { tone: BadgeTone; icon?: LucideIcon; children: ReactNode; className?: string }) {
  const Icon = icon ?? look[tone].icon
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center gap-1.5 rounded-full border py-0.5 pr-2.5 pl-2 text-small font-medium whitespace-nowrap text-ink',
        look[tone].box,
        className,
      )}
    >
      <Icon aria-hidden size={14} strokeWidth={2} className={look[tone].mark} />
      {children}
    </span>
  )
}

/** A value nobody recorded. Distinct from „Žádné“, which someone confirmed. */
export function Missing({ children = 'Nezadáno' }: { children?: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1 font-normal text-muted">
      <CircleHelp aria-hidden size={14} />
      {children}
    </span>
  )
}
