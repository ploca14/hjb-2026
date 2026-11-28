import type { ReactNode } from 'react'

/**
 * The one page header of the app: title, a one-line subtitle and actions on the right. The subtitle line is always
 * reserved (truncated, never wraps), so every page puts its content at the same height and switching pages doesn't
 * shift anything. Pages add no margin or max-width of their own around it. `titleAside` sits right after the title,
 * like the series switcher on the series detail.
 */
export function PageHeader({
  title,
  titleAside,
  subtitle,
  actions,
}: {
  title: ReactNode
  titleAside?: ReactNode
  subtitle?: ReactNode
  actions?: ReactNode
}) {
  return (
    <header className="mb-5 flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
      <div className="flex h-14 min-w-0 flex-1 basis-64 flex-col justify-center">
        <div className="flex min-w-0 items-center gap-3">
          <h1 className="m-0 min-w-0 truncate text-h1 font-semibold text-ink">{title}</h1>
          {titleAside}
        </div>
        <p className="m-0 mt-1 h-[18px] truncate text-small text-muted">{subtitle}</p>
      </div>
      {actions && <div className="flex max-w-full shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </header>
  )
}
