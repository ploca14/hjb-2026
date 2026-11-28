import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { ChevronRight, CircleCheck, CircleX } from 'lucide-react'
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from '@ui-sdk/react/collapsible'
import { cn } from '../../../lib/cn'

// AI Elements "Trace" on UI SDK: one line per thing the agent did. The title states the status in words, because colour
// and motion alone don't reach everyone.
export type TraceStatus = 'running' | 'done' | 'error' | 'pending'

export function Trace({ children }: { children: ReactNode }) {
  return <div className="flex flex-col gap-1 text-small">{children}</div>
}

export function TraceLine({
  icon: Icon,
  status = 'done',
  title,
  description,
}: {
  icon: LucideIcon
  status?: TraceStatus
  title: string
  description?: string
}) {
  const StatusIcon = status === 'error' ? CircleX : status === 'done' ? CircleCheck : Icon
  return (
    <span data-status={status} className="flex min-w-0 items-center gap-2 text-muted">
      <StatusIcon
        size={16}
        aria-hidden
        className={cn('shrink-0', status === 'done' && 'text-ok', status === 'error' && 'text-warn')}
      />
      <span
        className={cn(
          'truncate',
          status === 'running' ? 'animate-pulse text-ink motion-reduce:animate-none' : status === 'pending' ? 'text-muted' : 'text-ink',
        )}
      >
        {title}
      </span>
      {description && <span className="shrink-0 text-muted">{description}</span>}
    </span>
  )
}

export function TraceCollapsible({ line, children }: { line: ReactNode; children: ReactNode }) {
  return (
    <Collapsible>
      <CollapsibleTrigger className="group flex w-full cursor-pointer items-center gap-1 rounded-md border-0 bg-transparent p-0 text-left outline-none hover:bg-subtle focus-visible:outline-2 focus-visible:outline-ink">
        <span className="min-w-0 flex-1">{line}</span>
        <ChevronRight
          size={14}
          aria-hidden
          className="shrink-0 text-muted transition-transform duration-150 group-data-open:rotate-90 motion-reduce:transition-none"
        />
      </CollapsibleTrigger>
      <CollapsiblePanel className="mt-1 ml-6 text-small text-muted">{children}</CollapsiblePanel>
    </Collapsible>
  )
}
