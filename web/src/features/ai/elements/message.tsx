import type { ReactNode } from 'react'
import { cn } from '../../../lib/cn'

// AI Elements "Message": the person's text is a muted bubble on the right, the agent's reply is plain text on the left.
export function Message({ from, children }: { from: 'user' | 'assistant'; children: ReactNode }) {
  return (
    <div data-from={from} className={cn('flex flex-col gap-2', from === 'user' ? 'items-end' : 'items-stretch')}>
      {children}
    </div>
  )
}

export function MessageContent({ from, children }: { from: 'user' | 'assistant'; children: ReactNode }) {
  return from === 'user' ? (
    <div className="max-w-[85%] rounded-2xl bg-subtle px-3 py-2 whitespace-pre-wrap">{children}</div>
  ) : (
    <div className="whitespace-pre-wrap">{children}</div>
  )
}
