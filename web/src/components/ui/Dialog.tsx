import {
  DialogBackdrop,
  DialogClose as UiDialogClose,
  DialogContent as UiDialogContent,
  DialogDescription as UiDialogDescription,
  DialogTitle as UiDialogTitle,
} from '@ui-sdk/react/dialog'
import { X } from 'lucide-react'
import type { ComponentProps, ReactNode } from 'react'
import { cn } from '../../lib/cn'
import { focusRing, pressable } from './Button'

export { Dialog, DialogClose, DialogTrigger, createDialogController } from '@ui-sdk/react/dialog'

export type DialogContentProps = Omit<ComponentProps<typeof UiDialogContent>, 'className' | 'children'> & {
  size?: 'sm' | 'md' | 'lg'
  /** Corner X button; on by default. */
  showClose?: boolean
  className?: string
  children?: ReactNode
}

const widths = { sm: 'w-[min(420px,calc(100vw-2rem))]', md: 'w-[min(560px,calc(100vw-2rem))]', lg: 'w-[min(760px,calc(100vw-2rem))]' }
/**
 * Backdrop + centered panel. It ends above `--overlay-bottom-reserve` (bottom space kept free by something else,
 * 0px by default) and scrolls inside when taller; DialogTitle and DialogFooter stay in view.
 * Put a DialogTitle inside; it names the dialog.
 */
export function DialogContent({ size = 'md', showClose = true, className, children, ...props }: DialogContentProps) {
  return (
    <>
      <DialogBackdrop
        className={cn(
          'fixed inset-0 z-50 bg-ink/40',
          'transition-opacity duration-200 ease-out data-starting-style:opacity-0 data-ending-style:opacity-0 data-ending-style:duration-150',
        )}
      />
      <UiDialogContent
        {...props}
        className={cn(
          'fixed inset-x-0 top-4 bottom-[max(1rem,var(--overlay-bottom-reserve))] z-50 m-auto h-fit max-h-[calc(100dvh-1rem-max(1rem,var(--overlay-bottom-reserve)))] overflow-y-auto rounded-lg border-0 bg-surface p-6 text-ink shadow-pop',
          'transition-[opacity,scale] duration-200 ease-out',
          'data-starting-style:scale-96 data-starting-style:opacity-0 data-ending-style:scale-96 data-ending-style:opacity-0 data-ending-style:duration-150',
          'motion-reduce:transition-opacity',
          widths[size],
          className,
        )}
      >
        {children}
        {showClose ? (
          <UiDialogClose
            aria-label="Zavřít"
            className={cn('absolute top-4 right-4 grid size-8 cursor-pointer place-items-center rounded-md text-muted hover:bg-subtle hover:text-ink', focusRing, pressable)}
          >
            <X aria-hidden size={18} />
          </UiDialogClose>
        ) : null}
      </UiDialogContent>
    </>
  )
}

export function DialogTitle({ className, ...props }: Omit<ComponentProps<typeof UiDialogTitle>, 'className'> & { className?: string }) {
  return <UiDialogTitle {...props} className={cn('sticky -top-6 z-10 m-0 -mx-6 -mt-6 bg-surface px-6 pt-6 pr-16 pb-2 text-h2 font-semibold text-ink', className)} />
}

export function DialogDescription({
  className,
  ...props
}: Omit<ComponentProps<typeof UiDialogDescription>, 'className'> & { className?: string }) {
  return <UiDialogDescription {...props} className={cn('mt-1 mb-0 text-body text-muted', className)} />
}

/** Right-aligned action row at the bottom of a dialog. */
export function DialogFooter({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cn('sticky -bottom-6 z-10 mt-3 -mb-3 flex flex-wrap items-center justify-end gap-2 bg-surface py-3', className)}>{children}</div>
}
