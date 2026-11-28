import {
  Pagination,
  PaginationEllipsis,
  PaginationItem,
  PaginationLink,
  PaginationList,
  PaginationNext,
  PaginationPrevious,
} from '@ui-sdk/react/pagination'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { focusRing, pressable } from '../../components/ui/Button'
import { cn } from '../../lib/cn'

const item = cn(
  'inline-flex h-8 min-w-8 cursor-pointer items-center justify-center rounded-md px-2 text-small font-medium tabular-nums text-ink select-none hover:bg-surface',
  focusRing,
  pressable,
)

export function SeriesPagination({
  page,
  total,
  pageSize,
  disabled,
  onPageChange,
}: {
  page: number
  total: number
  pageSize: number
  disabled?: boolean
  onPageChange: (page: number) => void
}) {
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1
  const to = Math.min(page * pageSize, total)
  return (
    <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
      <p className="m-0 text-small text-muted tabular-nums">
        {from}–{to} z {total}
      </p>
      {total > pageSize && (
        <Pagination
          aria-label="Stránkování sérií"
          total={total}
          pageSize={pageSize}
          page={page}
          disabled={disabled}
          onPageChange={(next) => onPageChange(next)}
        >
          <PaginationList className="m-0 flex list-none items-center gap-1 p-0">
            {({ items }) => (
              <>
                <PaginationItem>
                  <PaginationPrevious
                    aria-label="Předchozí strana"
                    className={cn(item, 'data-disabled:cursor-not-allowed data-disabled:opacity-40 data-disabled:active:scale-100')}
                  >
                    <ChevronLeft aria-hidden size={16} />
                  </PaginationPrevious>
                </PaginationItem>
                {items.map((p) => (
                  <PaginationItem key={p}>
                    {typeof p === 'number' ? (
                      <PaginationLink
                        page={p}
                        aria-label={`Strana ${p}`}
                        className={cn(item, 'data-current:bg-action data-current:text-on-strong data-current:hover:bg-action-hover')}
                      />
                    ) : (
                      <PaginationEllipsis className="inline-flex h-8 min-w-6 items-center justify-center text-small text-muted" />
                    )}
                  </PaginationItem>
                ))}
                <PaginationItem>
                  <PaginationNext
                    aria-label="Další strana"
                    className={cn(item, 'data-disabled:cursor-not-allowed data-disabled:opacity-40 data-disabled:active:scale-100')}
                  >
                    <ChevronRight aria-hidden size={16} />
                  </PaginationNext>
                </PaginationItem>
              </>
            )}
          </PaginationList>
        </Pagination>
      )}
    </div>
  )
}
