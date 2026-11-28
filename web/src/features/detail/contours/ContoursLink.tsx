import { Link } from '@tanstack/react-router'
import { Layers } from 'lucide-react'
import { Button } from '../../../components/ui/Button'
import { cn } from '../../../lib/cn'

/** Opens the contours drawer of a course by putting `?kontury=<courseId>` in the URL. */
export function ContoursLink({ courseId, code, onOpen, className }: { courseId: number; code?: string; onOpen?: () => void; className?: string }) {
  return (
    <Button
      variant="secondary"
      size="sm"
      icon={Layers}
      aria-haspopup="dialog"
      aria-label={code ? `Kontury kurzu ${code}` : 'Kontury'}
      className={cn('ml-2 h-7 px-2.5 font-medium', className)}
      onClick={onOpen}
      render={<Link from="/series/$id" to="." search={(prev) => ({ ...prev, kontury: courseId })} />}
    >
      Kontury
    </Button>
  )
}
