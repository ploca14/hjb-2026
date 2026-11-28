import type { ComponentProps, ReactNode } from 'react'
import { cn } from '../../lib/cn'

export function Card({ className, ...props }: ComponentProps<'section'>) {
  return <section {...props} className={cn('min-w-0 rounded-lg border border-line bg-surface shadow-card', className)} />
}

export function CardHeader({ id, title, meta, actions }: { id: string; title: ReactNode; meta?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="flex min-h-14 flex-wrap items-center justify-between gap-x-4 gap-y-2 px-5 py-3">
      <div className="flex min-w-0 items-baseline gap-3">
        <h2 id={id} className="m-0 text-h3 font-semibold text-ink">
          {title}
        </h2>
        {meta && <span className="text-small text-muted tabular-nums">{meta}</span>}
      </div>
      {actions && <div className="flex items-center gap-2">{actions}</div>}
    </header>
  )
}
