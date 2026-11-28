import type { LucideIcon } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { ChevronDown, ChevronRight, CircleX } from 'lucide-react'
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from '@ui-sdk/react/collapsible'
import { cn } from '../../../lib/cn'
import './shimmer.css'

// AI Elements "Trace" on UI SDK, quiet like T3's activity log: muted text, the action's own icon, the chevron right
// after the title. The title says the status in words; colour and motion only repeat it.
export type TraceStatus = 'running' | 'done' | 'error'

export function Trace({ children }: { children: ReactNode }) {
  return <div className="flex flex-col gap-0.5 text-small text-muted">{children}</div>
}

export function TraceLine({
  icon: Icon,
  status = 'done',
  title,
  description,
  indicator,
}: {
  icon: LucideIcon
  status?: TraceStatus
  title: string
  description?: string
  indicator?: ReactNode
}) {
  const StatusIcon = status === 'error' ? CircleX : Icon
  return (
    <span data-status={status} className="flex h-6 min-w-0 items-center gap-2">
      <StatusIcon size={15} strokeWidth={1.75} aria-hidden className={cn('shrink-0', status === 'error' && 'text-warn')} />
      <span className={cn('truncate', status === 'running' && 'ai-shimmer', status === 'error' && 'text-warn')}>{title}</span>
      {description && <span className="shrink-0 tabular-nums opacity-70">{description}</span>}
      {indicator}
    </span>
  )
}

const triggerClass =
  'group/trace flex w-full cursor-pointer items-center rounded-sm border-0 bg-transparent p-0 text-left text-inherit outline-none transition-colors duration-150 hover:text-ink focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-ink data-open:text-ink motion-reduce:transition-none'

const chevron = (Icon: LucideIcon) => (
  <Icon
    size={14}
    strokeWidth={1.75}
    aria-hidden
    className="shrink-0 transition-[rotate] duration-150 group-data-open/trace:rotate-90 motion-reduce:transition-none"
  />
)

/** A step that expands to show what it did. */
export function TraceCollapsible({
  icon,
  status,
  title,
  description,
  children,
}: {
  icon: LucideIcon
  status?: TraceStatus
  title: string
  description?: string
  children: ReactNode
}) {
  return (
    <Collapsible>
      <CollapsibleTrigger className={triggerClass}>
        <TraceLine icon={icon} status={status} title={title} description={description} indicator={chevron(ChevronRight)} />
      </CollapsibleTrigger>
      <CollapsiblePanel className="my-1 ml-[7px] border-l border-line py-0.5 pl-[16px] leading-5 text-muted">{children}</CollapsiblePanel>
    </Collapsible>
  )
}

/** Several steps under one summary line, like "Continued for 3m 59s". Open while running, folded once done. */
export function TraceGroup({ summary, running, children }: { summary: string; running: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(running)
  useEffect(() => {
    setOpen(running)
  }, [running])
  return (
    <Collapsible open={open} onOpenChange={(next) => setOpen(next)}>
      <CollapsibleTrigger className={cn(triggerClass, 'h-6 gap-1')}>
        <span className={cn('truncate', running && 'ai-shimmer')}>{summary}</span>
        <ChevronDown
          size={14}
          strokeWidth={1.75}
          aria-hidden
          className="shrink-0 transition-[rotate] duration-150 group-data-open/trace:rotate-180 motion-reduce:transition-none"
        />
      </CollapsibleTrigger>
      <CollapsiblePanel className="flex flex-col">{children}</CollapsiblePanel>
    </Collapsible>
  )
}
