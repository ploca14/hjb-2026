import type { HTMLAttributes } from 'react'

/** White panel. Pass `flush` for edge-to-edge content (tables); headings then bring their own padding. */
export function Card({ className = '', flush, ...props }: HTMLAttributes<HTMLDivElement> & { flush?: boolean }) {
  return <div className={`rounded-lg border border-line bg-white ${flush ? 'overflow-hidden' : 'p-4'} ${className}`} {...props} />
}
