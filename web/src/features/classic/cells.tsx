import { Avatar } from '../../components/ui/Avatar'
import { STRIP_CODES } from '../../components/ui/StepStrip'

/** Avatar and name, cut with an ellipsis (the cell's title has the full name). */
export function Person({ name }: { name: string | null }) {
  if (!name) return null
  return (
    <span className="flex min-w-0 items-center gap-1.5">
      <Avatar name={name} />
      <span className="truncate">{name}</span>
    </span>
  )
}

const pulse = 'animate-pulse bg-subtle motion-reduce:animate-none'

export function SkeletonPerson() {
  return (
    <span aria-hidden className="flex items-center gap-1.5">
      <span className={`size-6 shrink-0 rounded-full ${pulse}`} />
      <span className={`block h-3 w-16 rounded-sm ${pulse}`} />
    </span>
  )
}

export function SkeletonSteps() {
  return (
    <span aria-hidden className="flex gap-1">
      {STRIP_CODES.map((c) => (
        <span key={c} className={`size-6 rounded-sm ${pulse}`} />
      ))}
    </span>
  )
}
