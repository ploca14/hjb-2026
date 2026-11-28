import type { ReactNode } from 'react'

/**
 * The one page header of the app: title, a one-line subtitle and actions on the right. The subtitle line is always
 * reserved (truncated, never wraps), so every page puts its content at the same height and switching pages doesn't
 * shift anything. Pages add no margin or max-width of their own around it.
 */
export function PageHeader({ title, subtitle, actions }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="mb-5 flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
      <div className="flex h-14 min-w-0 flex-1 basis-64 flex-col justify-center">
        <h1 className="m-0 truncate text-h1 font-semibold text-ink">{title}</h1>
        <p className="m-0 mt-1 h-[18px] truncate text-small text-muted">{subtitle}</p>
      </div>
      {actions && <div className="flex max-w-full shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </header>
  )
}
