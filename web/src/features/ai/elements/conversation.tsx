import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { ScrollArea, ScrollAreaContent, ScrollAreaScrollbar, ScrollAreaThumb, ScrollAreaViewport } from '@ui-sdk/react/scroll-area'
import { cn } from '../../../lib/cn'

// AI Elements "Conversation" on UI SDK: the scroll area follows streamed content and stops when the reader scrolls up.
// As tall as its content up to the root's max-height (pass one in className), then it scrolls; the viewport shrinks
// with the root, so the log never spills over what comes after it.
export function Conversation({ label, className, children }: { label: string; className?: string; children: ReactNode }) {
  return (
    <ScrollArea stickToEnd className={cn('relative flex min-h-0 flex-col', className)}>
      <ScrollAreaViewport role="log" aria-label={label} className="min-h-0 w-full overflow-y-auto outline-none">
        <ScrollAreaContent className="flex min-h-full flex-col gap-6 px-5 py-5">{children}</ScrollAreaContent>
      </ScrollAreaViewport>
      <ScrollAreaScrollbar className="flex w-2 p-0.5">
        <ScrollAreaThumb className="w-full rounded-full bg-line-strong" />
      </ScrollAreaScrollbar>
    </ScrollArea>
  )
}

export function ConversationEmptyState({
  icon: Icon,
  title,
  description,
  children,
}: {
  icon: LucideIcon
  title: string
  description?: string
  children?: ReactNode
}) {
  return (
    <div className="my-auto flex flex-col items-center gap-4 px-2 text-center">
      <span className="flex size-10 items-center justify-center rounded-xl bg-subtle">
        <Icon size={18} strokeWidth={1.75} aria-hidden />
      </span>
      <div className="flex flex-col gap-1">
        <p className="m-0 text-body font-semibold text-balance">{title}</p>
        {description && <p className="m-0 text-small text-balance text-muted">{description}</p>}
      </div>
      {children}
    </div>
  )
}
