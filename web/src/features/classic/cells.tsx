import { STRIP_CODES } from '../../components/ui/StepStrip'
import { surname } from '../../ui/format'

/** The surname only, as the Access main screen listed staff (no avatar, so it fits); the cell's title has the full name. */
export function Person({ name }: { name: string | null }) {
  if (!name) return null
  return <span className="block truncate">{surname(name)}</span>
}

const pulse = 'animate-pulse bg-subtle motion-reduce:animate-none'

export function SkeletonPerson() {
  return <span aria-hidden className={`block h-3 w-14 rounded-sm ${pulse}`} />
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
