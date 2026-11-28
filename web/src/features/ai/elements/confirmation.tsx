import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { cn } from '../../../lib/cn'

// AI Elements "Confirmation" on our kit: the agent asks before anything changes. Pending shows the request and
// the actions; once decided, the card shrinks to one quiet line that says what happened.
export type ConfirmationState = 'pending' | 'accepted' | 'rejected'

export function Confirmation({ state, children }: { state: ConfirmationState; children: ReactNode }) {
  return (
    <section
      data-state={state}
      className={cn(
        'flex flex-col gap-3 rounded-xl border p-3 transition-colors duration-150 motion-reduce:transition-none',
        state === 'pending' ? 'border-line-strong bg-surface shadow-card' : 'border-line bg-surface',
      )}
    >
      {children}
    </section>
  )
}

export function ConfirmationRequest({
  icon: Icon,
  label,
  title,
  children,
}: {
  icon: LucideIcon
  label: string
  title: ReactNode
  children?: ReactNode
}) {
  return (
    <div className="flex flex-col gap-1">
      <span className="flex items-center gap-1.5 text-small text-muted">
        <Icon size={14} strokeWidth={1.75} aria-hidden />
        {label}
      </span>
      <p className="m-0 leading-5 font-medium text-pretty">{title}</p>
      {children && <div className="text-small leading-5 text-muted">{children}</div>}
    </div>
  )
}

export function ConfirmationActions({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap items-center gap-2">{children}</div>
}

export function ConfirmationOutcome({
  icon: Icon,
  tone = 'muted',
  children,
}: {
  icon: LucideIcon
  tone?: 'muted' | 'warn'
  children: ReactNode
}) {
  return (
    <p
      className={cn('m-0 flex items-start gap-1.5 text-small leading-5', tone === 'warn' ? 'text-warn' : 'text-muted')}
    >
      <Icon size={15} strokeWidth={1.75} aria-hidden className="mt-0.5 shrink-0" />
      <span className="min-w-0">{children}</span>
    </p>
  )
}
