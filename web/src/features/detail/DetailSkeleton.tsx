import { cn } from '../../lib/cn'
import { Card } from './Card'

const bar = 'block rounded-sm bg-subtle animate-pulse motion-reduce:animate-none'

/** A grey bar of the given size, staggered a little so the page doesn't pulse in one block. */
function Bar({ className, delay = 0 }: { className: string; delay?: number }) {
  return <span aria-hidden className={cn(bar, className)} style={delay ? { animationDelay: `${delay}ms` } : undefined} />
}

/**
 * The series detail while it loads, in the page's own shape (Milan, 28. 11.: a lone „Načítám…“ box under „Detail série“
 * looked broken): the tree and Termíny on the left, the header, „Teď na řadě“, the overview and the tabs. The blocks have
 * the real cards' heights, so nothing jumps when the data arrives.
 */
// The header sits on the page background, where bg-subtle would vanish, so its bars use the darker line grey.
export function DetailHeaderSkeleton() {
  return (
    <header className="mb-5 flex flex-col">
      <div className="flex min-h-10 items-center">
        <Bar className="h-7 w-64 bg-line" />
      </div>
      <div className="mt-0.5 flex h-[18px] items-center">
        <Bar className="h-3 w-96 max-w-full bg-line" delay={60} />
      </div>
    </header>
  )
}

export function DetailAsideSkeleton() {
  return (
    <>
      <Card className="p-2">
        <div className="flex min-h-8 items-center pl-2">
          <Bar className="h-2.5 w-24" />
        </div>
        <div className="flex flex-col gap-1 px-2 pt-1 pb-1">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className={cn('flex h-9 items-center justify-between gap-3', i > 0 && 'pl-5')}>
              <Bar className={cn('h-3', i === 0 ? 'w-32' : 'w-20')} delay={i * 60} />
              {i > 0 && <Bar className="h-2.5 w-16" delay={i * 60} />}
            </div>
          ))}
        </div>
      </Card>
      <Card className="p-2">
        <div className="flex min-h-8 items-center pl-2">
          <Bar className="h-2.5 w-16" />
        </div>
        <div className="flex flex-col gap-3 px-2 pt-2 pb-2">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="flex flex-col gap-1.5">
              <Bar className="h-2.5 w-20" delay={i * 60} />
              <div className="flex items-center justify-between">
                <Bar className="h-3.5 w-16" delay={i * 60} />
                <Bar className="h-2.5 w-12" delay={i * 60} />
              </div>
            </div>
          ))}
        </div>
      </Card>
    </>
  )
}

export function DetailMainSkeleton() {
  return (
    <div role="status" aria-label="Načítám detail série…" className="flex min-w-0 flex-col gap-5">
      {/* Teď na řadě: the label, the step name, the deadline, Řešitel on the action's line. */}
      <Card className="p-6">
        <Bar className="h-2.5 w-24" />
        <Bar className="mt-4 h-10 w-72 max-w-full" delay={60} />
        <Bar className="mt-4 h-3 w-44" delay={120} />
        <div className="mt-5 flex flex-wrap items-end justify-between gap-4">
          <div className="flex flex-col gap-2">
            <Bar className="h-2.5 w-36" delay={180} />
            <Bar className="h-10 w-80 max-w-full rounded-md" delay={180} />
          </div>
          <Bar className="h-10 w-48 rounded-md" delay={240} />
        </div>
      </Card>
      {/* The step strip. */}
      <Card className="p-6">
        <div className="flex items-center gap-3">
          {Array.from({ length: 7 }, (_, i) => (
            <div key={i} className="flex min-w-0 flex-1 items-center gap-2">
              <span aria-hidden className={cn(bar, 'size-6 shrink-0 rounded-full')} style={{ animationDelay: `${i * 50}ms` }} />
              <Bar className="h-3 w-14 min-w-0" delay={i * 50} />
              {i < 6 && <span aria-hidden className="h-px min-w-3 flex-1 bg-line" />}
            </div>
          ))}
        </div>
      </Card>
      {/* The tabs and the first rows of Kurzy. */}
      <Card>
        <div className="flex h-14 items-center gap-6 border-b border-line px-6">
          <Bar className="h-3 w-16" />
          <Bar className="h-3 w-20" delay={60} />
        </div>
        <div className="flex flex-col">
          {[0, 1].map((i) => (
            <div key={i} className="flex h-20 items-center gap-6 border-b border-line px-6 last:border-b-0">
              <div className="flex flex-col gap-2">
                <Bar className="h-3.5 w-12" delay={i * 80} />
                <Bar className="h-2.5 w-28" delay={i * 80} />
              </div>
              <Bar className="ml-auto h-7 w-32 rounded-full" delay={i * 80} />
              <Bar className="h-7 w-28 rounded-full" delay={i * 80} />
            </div>
          ))}
        </div>
      </Card>
    </div>
  )
}
