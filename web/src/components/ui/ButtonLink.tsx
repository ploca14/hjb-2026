import { createLink } from '@tanstack/react-router'
import { Button as UiButton } from '@ui-sdk/react/button'
import type { LucideIcon } from 'lucide-react'
import { forwardRef, type AnchorHTMLAttributes } from 'react'
import { cn } from '../../lib/cn'
import { Button, focusRing, type ButtonSize, type ButtonVariant } from './Button'

type Props = Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'children'> & {
  /** `text` looks like an inline link; the others look like the kit buttons. */
  variant?: ButtonVariant | 'text'
  size?: ButtonSize
  icon?: LucideIcon
  children?: React.ReactNode
}

const textLink = cn('cursor-pointer rounded-sm font-medium text-ink underline-offset-2 hover:underline', focusRing)

const ButtonLinkBase = forwardRef<HTMLAnchorElement, Props>(function ButtonLinkBase(
  { variant = 'secondary', size = 'md', icon, className, children, ...anchor },
  ref,
) {
  if (variant === 'text')
    return (
      <UiButton render={<a ref={ref} {...anchor} />} className={cn(textLink, className)}>
        {children}
      </UiButton>
    )
  return (
    <Button variant={variant} size={size} icon={icon} className={className} render={<a ref={ref} {...anchor} />}>
      {children}
    </Button>
  )
})

/**
 * A router link that is a UI SDK button: typed like `<Link to params search>`, looks like a kit button (or an inline
 * link with `variant="text"`), and is visible to assistive tech and the agent bridge by its name.
 */
export const ButtonLink = createLink(ButtonLinkBase)
