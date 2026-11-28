import { cn } from '../../lib/cn'

export const initials = (name: string | null | undefined) =>
  (name ?? '')
    .split(/\s+/)
    .filter((w) => w && !w.endsWith('.'))
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('') || '–'

/** Figma "Avatar": initials on brand-bg. */
export function Avatar({ name, size = 'sm', className }: { name: string | null | undefined; size?: 'sm' | 'md'; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        'inline-flex shrink-0 items-center justify-center rounded-full bg-brand-bg font-medium text-ink',
        size === 'sm' ? 'size-6 text-caption' : 'size-8 text-small',
        className,
      )}
    >
      {initials(name)}
    </span>
  )
}
