import type { ReactElement, ReactNode } from 'react'
import { Tooltip, TooltipContent, TooltipTrigger } from '@ui-sdk/react/tooltip'
import { cn } from '../../lib/cn'

/** Names an icon-only control of the collapsed sidebar. Renders the child unchanged when `enabled` is false. */
export function RailTooltip({ label, enabled = true, children }: { label: ReactNode; enabled?: boolean; children: ReactElement }) {
  if (!enabled) return children
  return (
    <Tooltip delay={300}>
      <TooltipTrigger render={children} />
      <TooltipContent
        side="right"
        sideOffset={8}
        className={cn(
          'm-0 rounded-sm border-0 bg-ink px-2 py-1 text-small font-medium whitespace-nowrap text-on-strong shadow-pop',
          'origin-(--transform-origin) transition-[opacity,scale] duration-150 ease-out',
          'data-starting-style:scale-95 data-starting-style:opacity-0 data-ending-style:scale-95 data-ending-style:opacity-0',
          'data-instant:transition-none motion-reduce:transition-opacity',
        )}
      >
        {label}
      </TooltipContent>
    </Tooltip>
  )
}
