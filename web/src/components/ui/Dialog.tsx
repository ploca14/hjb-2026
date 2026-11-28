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

export { Dialog, DialogClose, DialogTrigger, createDialogController } from '@ui-sdk/react/dialog'

export type DialogContentProps = Omit<ComponentProps<typeof UiDialogContent>, 'className' | 'children'> & {
  size?: 'sm' | 'md' | 'lg'
  /** Corner X button; on by default. */
  showClose?: boolean
  className?: string
  children?: ReactNode
}

const widths = { sm: 'w-[min(420px,calc(100vw-2rem))]', md: 'w-[min(560px,calc(100vw-2rem))]', lg: 'w-[min(760px,calc(100vw-2rem))]' }

/** Backdrop + centered panel. Put a DialogTitle inside; it names the dialog. */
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
          'fixed inset-0 z-50 m-auto h-fit max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-lg border-0 bg-surface p-6 text-ink shadow-pop',
          'transition-[opacity,scale] duration-200 ease-out',
          'data-starting-style:scale-96 data-starting-style:opacity-0 data-ending-style:scale-96 data-ending-style:opacity-0 data-ending-style:duration-150',
          'motion-reduce:transition-opacity',
          widths[size],
          showClose && 'pr-14',
          className,
        )}
      >
        {children}
        {showClose ? (
          <UiDialogClose
            aria-label="Zavřít"
            className="absolute top-4 right-4 grid size-8 cursor-pointer place-items-center rounded-md text-muted transition-[scale,background-color,color] duration-150 ease-out outline-none hover:bg-subtle hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink active:scale-[0.97] motion-reduce:transition-none"
          >
            <X aria-hidden size={18} />
          </UiDialogClose>
        ) : null}
      </UiDialogContent>
    </>
  )
}

export function DialogTitle({ className, ...props }: Omit<ComponentProps<typeof UiDialogTitle>, 'className'> & { className?: string }) {
  return <UiDialogTitle {...props} className={cn('m-0 text-h2 font-semibold text-ink', className)} />
}

export function DialogDescription({
  className,
  ...props
}: Omit<ComponentProps<typeof UiDialogDescription>, 'className'> & { className?: string }) {
  return <UiDialogDescription {...props} className={cn('mt-1 mb-0 text-body text-muted', className)} />
}

/** Right-aligned action row at the bottom of a dialog. */
export function DialogFooter({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cn('mt-6 flex flex-wrap items-center justify-end gap-2', className)}>{children}</div>
}
