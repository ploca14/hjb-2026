import { Layers } from 'lucide-react'
import { ButtonLink } from '../../../components/ui/ButtonLink'
import { cn } from '../../../lib/cn'

/** Opens the contours drawer of a course by putting `?kontury=<courseId>` in the URL. */
export function ContoursLink({
  courseId,
  code,
  label = 'Kontury',
  size = 'sm',
  onOpen,
  className,
}: {
  courseId: number
  code?: string
  /** Visible text; the accessible name always names the course. */
  label?: string
  size?: 'sm' | 'md'
  onOpen?: () => void
  className?: string
}) {
  return (
    <ButtonLink
      variant="secondary"
      size={size}
      icon={Layers}
      aria-haspopup="dialog"
      aria-label={code ? `Kontury kurzu ${code}` : 'Kontury'}
      className={cn(size === 'sm' && 'h-7 px-2.5', 'ml-2 font-medium', className)}
      onClick={onOpen}
      from="/series/$id"
      to="."
      search={(prev) => ({ ...prev, kontury: courseId })}
    >
      {label}
    </ButtonLink>
  )
}
