import {
  Pagination as UiPagination,
  PaginationEllipsis,
  PaginationItem,
  PaginationLink,
  PaginationList,
  PaginationNext,
  PaginationPrevious,
} from '@ui-sdk/react/pagination'
import type { ReactNode } from 'react'
import { cn } from '../../lib/cn'
import { focusRing, pressable } from './Button'

export type PaginationProps = {
  /** Current page, from 1. */
  page: number
  total: number
  pageSize: number
  onPageChange: (page: number) => void
  /** Accessible name of the navigation landmark. */
  label: string
  /** Left of the pages, e.g. „Zobrazeno 1–50 z 85“. */
  info?: ReactNode
  className?: string
}

const step = cn(
  'inline-flex h-8 cursor-pointer items-center rounded-md px-3 text-small font-medium whitespace-nowrap text-ink hover:bg-subtle',
  'data-disabled:cursor-default data-disabled:text-line-strong data-disabled:hover:bg-transparent data-disabled:active:scale-100',
  focusRing,
  pressable,
)

const pageLink = cn(
  'inline-flex h-8 min-w-8 cursor-pointer items-center justify-center rounded-sm border border-line bg-surface px-2 text-small font-medium text-ink tabular-nums hover:border-line-strong',
  'data-current:cursor-default data-current:border-action data-current:bg-action data-current:text-on-strong',
  // Scale only: fill and label colour swap in the same frame, never mid-fade.
  'transition-[scale] duration-150 ease-out active:scale-[0.97] motion-reduce:transition-none',
  focusRing,
)

/** Figma Pagination: „1–12 z 42“, then ‹ Předchozí, pages and Další ›. Pages appear only when there is more than one. */
export function Pagination({ page, total, pageSize, onPageChange, label, info, className }: PaginationProps) {
  const pageCount = Math.max(1, Math.ceil(total / pageSize))
  return (
    <div className={cn('flex min-h-12 flex-wrap items-center justify-between gap-x-4 gap-y-2 py-2 pr-2 pl-3', className)}>
      {info ? <p className="m-0 text-small text-muted tabular-nums">{info}</p> : null}
      {pageCount > 1 && (
        <UiPagination className="ml-auto" aria-label={label} page={Math.min(page, pageCount)} pageCount={pageCount} onPageChange={(p) => onPageChange(p)}>
          <PaginationList className="m-0 flex list-none items-center gap-1.5 p-0">
            {({ items }) => (
              <>
                <PaginationItem>
                  <PaginationPrevious className={step}>
                    <span aria-hidden>‹&nbsp;</span>Předchozí
                  </PaginationPrevious>
                </PaginationItem>
                {items.map((item) => (
                  <PaginationItem key={item}>
                    {typeof item === 'number' ? (
                      <PaginationLink page={item} className={pageLink} />
                    ) : (
                      <PaginationEllipsis className="inline-flex h-8 min-w-6 items-center justify-center text-small text-muted">…</PaginationEllipsis>
                    )}
                  </PaginationItem>
                ))}
                <PaginationItem>
                  <PaginationNext className={step}>
                    Další<span aria-hidden>&nbsp;›</span>
                  </PaginationNext>
                </PaginationItem>
              </>
            )}
          </PaginationList>
        </UiPagination>
      )}
    </div>
  )
}
