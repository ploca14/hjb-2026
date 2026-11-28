import { Button as UiButton } from '@ui-sdk/react/button'
import { LoaderCircle, type LucideIcon } from 'lucide-react'
import type { ComponentProps, ReactNode } from 'react'
import { cn } from '../../lib/cn'

export type ButtonVariant = 'primary' | 'secondary' | 'ghost'
export type ButtonSize = 'md' | 'sm'

export const focusRing = 'outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-ink'

/** Press feedback shared by every pressable control. */
export const pressable =
  'transition-[scale,background-color,border-color,color] duration-150 ease-out active:scale-[0.97] motion-reduce:transition-none motion-reduce:active:scale-100'

const variants: Record<ButtonVariant, string> = {
  primary: 'bg-action text-on-strong hover:bg-action-hover',
  secondary: 'border border-line-strong bg-surface text-ink hover:bg-subtle',
  ghost: 'bg-transparent text-ink hover:bg-subtle',
}

const base = cn(
  'inline-flex shrink-0 cursor-pointer items-center justify-center rounded-md font-medium whitespace-nowrap select-none',
  'data-disabled:cursor-not-allowed data-disabled:opacity-45 data-disabled:active:scale-100 data-pending:cursor-progress',
  focusRing,
  pressable,
)

/** Button look for other UI SDK triggers (DialogTrigger, PopoverTrigger…), which render their own button. */
export const buttonClass = ({ variant = 'primary', size = 'md' }: { variant?: ButtonVariant; size?: ButtonSize } = {}) =>
  cn(base, variants[variant], size === 'md' ? 'h-10 gap-2 px-4 text-body' : 'h-8 gap-1.5 px-3 text-small')

type UiButtonProps = Omit<ComponentProps<typeof UiButton>, 'className' | 'children'>

export type ButtonProps = UiButtonProps & {
  variant?: ButtonVariant
  size?: ButtonSize
  /** Leading icon; replaced by a spinner while the returned Promise of onClick runs. */
  icon?: LucideIcon
  className?: string
  children?: ReactNode
}

function Spinner({ size, overlay }: { size: number; overlay?: boolean }) {
  return (
    <LoaderCircle
      aria-hidden
      size={size}
      className={cn(
        'hidden shrink-0 animate-spin in-data-pending:block motion-reduce:animate-none',
        overlay && 'absolute inset-0 m-auto',
      )}
    />
  )
}

/**
 * The button never changes size while pending: a leading icon turns into the spinner in place, and a
 * button without an icon fades its label out (it stays the accessible name) and shows the spinner over it.
 */
export function Button({ variant = 'primary', size = 'md', icon: Icon, className, children, ...props }: ButtonProps) {
  const iconSize = size === 'md' ? 18 : 16
  return (
    <UiButton {...props} className={cn(buttonClass({ variant, size }), !Icon && 'relative', className)}>
      {Icon ? <Icon aria-hidden size={iconSize} className="shrink-0 in-data-pending:hidden" /> : null}
      <Spinner size={iconSize} overlay={!Icon} />
      {Icon ? children : <span className="inline-flex items-center gap-1.5 in-data-pending:opacity-0">{children}</span>}
    </UiButton>
  )
}

export type IconButtonProps = UiButtonProps & {
  'aria-label': string
  icon: LucideIcon
  variant?: ButtonVariant
  size?: ButtonSize
  className?: string
}

export function IconButton({ variant = 'ghost', size = 'md', icon: Icon, className, ...props }: IconButtonProps) {
  const iconSize = size === 'md' ? 18 : 16
  return (
    <UiButton {...props} className={cn(base, variants[variant], size === 'md' ? 'size-10' : 'size-8', className)}>
      <Icon aria-hidden size={iconSize} className="shrink-0 in-data-pending:hidden" />
      <Spinner size={iconSize} />
    </UiButton>
  )
}
