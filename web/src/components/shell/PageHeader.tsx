import type { ReactNode } from 'react'
import { useDocumentTitle } from '../../lib/useDocumentTitle'

/**
 * The one page header of the app: title, a one-line subtitle and actions on the right. The subtitle line is always
 * reserved (truncated, never wraps), so every page puts its content at the same height and switching pages doesn't
 * shift anything. Pages add no margin or max-width of their own around it. `titleAside` sits right after the title,
 * like the series switcher on the series detail.
 */
export function PageHeader({
  title,
  documentTitle,
  titleAside,
  subtitle,
  actions,
}: {
  title: ReactNode
  /** The browser tab's title; defaults to `title` when that is text. */
  documentTitle?: string
  titleAside?: ReactNode
  subtitle?: ReactNode
  actions?: ReactNode
}) {
  useDocumentTitle(documentTitle ?? (typeof title === 'string' ? title : undefined))
  return (
    <header className="mb-5 flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
      <div className="flex min-w-0 flex-1 basis-64 flex-col">
        {/* The title row is as tall as a button, so the switcher and the actions on the right are centred on the title. */}
        <div className="flex min-h-10 min-w-0 items-center gap-3">
          <h1 className="m-0 min-w-0 truncate text-h1 font-semibold text-ink">{title}</h1>
          {titleAside}
        </div>
        {/* A div, not a p: a subtitle may hold a control with a tooltip, whose bubble is a div. */}
        <div className="mt-0.5 h-[18px] truncate text-small text-muted">{subtitle}</div>
      </div>
      {actions && <div className="flex min-h-10 max-w-full shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </header>
  )
}
