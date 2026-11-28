import { Copy } from 'lucide-react'
import type { ReactNode } from 'react'
import { cn } from '../../lib/cn'
import { focusRing } from './Button'
import { toast } from './toast'
import { Tooltip } from './Tooltip'

/**
 * Inline text that copies `value` on click, for what people paste elsewhere (RČ into ARIA or a request form). The icon
 * shows on hover and focus; its place is kept, so nothing moves.
 */
export function CopyText({ value, what, children, className }: { value: string; what: string; children: ReactNode; className?: string }) {
  const copy = () =>
    navigator.clipboard.writeText(value).then(
      () => toast({ title: `${what} zkopírováno`, duration: 2000 }),
      () => toast({ title: 'Kopírování se nepodařilo', description: 'Prohlížeč nepovolil zápis do schránky.', tone: 'warn' }),
    )
  return (
    <Tooltip
      interactive
      type="description"
      content="Kopírovat"
      onClick={copy}
      className={cn('group inline-flex cursor-pointer items-center gap-1 rounded-sm text-inherit hover:text-ink', focusRing, className)}
    >
      {children}
      <Copy
        aria-hidden
        size={12}
        className="shrink-0 opacity-0 transition-opacity duration-150 ease-out group-hover:opacity-100 group-focus-visible:opacity-100 motion-reduce:transition-none"
      />
    </Tooltip>
  )
}
