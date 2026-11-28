import {
  Tooltip as UiTooltip,
  TooltipContent as UiTooltipContent,
  TooltipTrigger as UiTooltipTrigger,
  type TooltipProps as UiTooltipProps,
} from '@ui-sdk/react/tooltip'
import { cloneElement, useLayoutEffect, useRef, useState, type ComponentProps, type PointerEvent as ReactPointerEvent, type ReactElement, type ReactNode } from 'react'
import { cn } from '../../lib/cn'
import { isInertTrigger, replayHover, useHoverWake, withRef, type HoverWake } from './hoverWake'

export { createTooltipController, TooltipTrigger, Tooltip as TooltipRoot } from '@ui-sdk/react/tooltip'

/** Hover delay of the first tooltip; the next one in the same pass opens at once (UI SDK groups them, no provider). */
export const TOOLTIP_DELAY = 500

/**
 * Dark bubble that grows out of its trigger (scale 0.97 → 1 + fade, 150 ms strong ease-out). A tooltip opened right
 * after another one has `data-instant` and skips the animation; reduced motion keeps only the fade.
 */
const tooltipBubble = cn(
  'z-50 m-0 max-w-64 rounded-sm border-0 bg-ink px-2.5 py-1.5 text-left text-caption text-on-strong shadow-pop',
  'origin-(--transform-origin) transition-[opacity,scale] duration-150 ease-out',
  'data-starting-style:opacity-0 data-ending-style:opacity-0 data-ending-style:duration-100',
  'motion-safe:data-starting-style:scale-[0.97] motion-safe:data-ending-style:scale-[0.97]',
  'data-instant:transition-none',
)

type ContentProps = Omit<ComponentProps<typeof UiTooltipContent>, 'className'> & { className?: string }

/** Styled content for custom compositions (a shared controller, an anchored hint). */
export function TooltipBubble({ className, sideOffset = 6, collisionPadding = 8, ...props }: ContentProps) {
  return (
    <UiTooltipContent
      sideOffset={sideOffset}
      collisionPadding={collisionPadding}
      className={cn(tooltipBubble, className)}
      {...props}
    />
  )
}

export type TooltipProps = Omit<ComponentProps<typeof UiTooltipTrigger>, 'content' | 'type'> &
  Pick<UiTooltipProps, 'type' | 'disabled' | 'toggleable' | 'delay' | 'closeDelay' | 'onOpenChange'> & {
    /** What the bubble says: plain text or a few lines, never links or buttons (a tooltip can't be focused). */
    content: ReactNode
    /**
     * The trigger element. A `<span>` by default, so a hint on a pill, badge or cell adds no tab stop and no nested
     * button. Set `interactive` when the trigger is itself a control (a button), or pass another `render`.
     */
    render?: ReactElement
    /** The trigger is a button: focusable, pressable, named by its text or `aria-label`. */
    interactive?: boolean
    side?: ContentProps['side']
    align?: ContentProps['align']
    contentClassName?: string
  }

/**
 * Kit tooltip: wraps `children` in a trigger and shows `content` on hover and keyboard focus. On a plain span or div
 * trigger it is lazy (see `useHoverWake`): the UI SDK tooltip mounts on the first hover, so long lists stay light.
 */
export function Tooltip({ interactive, ...given }: TooltipProps) {
  const props: TooltipProps = interactive && !given.render ? { ...given, render: <button type="button" /> } : given
  const { render = <span />, toggleable, children, ...rest } = props
  const lazy = !toggleable && isInertTrigger(render, rest)
  const { awake, wake, onPointerEnter } = useHoverWake(!lazy)
  if (awake) return <EagerTooltip {...props} wake={wake} />
  // Same element, classes and attributes as the real trigger, minus the tooltip's own ARIA (the bubble isn't there yet).
  const {
    content: _content,
    side: _side,
    align: _align,
    contentClassName: _contentClassName,
    type: _type,
    disabled: _disabled,
    delay: _delay,
    closeDelay: _closeDelay,
    onOpenChange: _onOpenChange,
    ...trigger
  } = rest
  const own = trigger as { onPointerEnter?: (event: ReactPointerEvent) => void }
  return cloneElement(render, {
    ...trigger,
    onPointerEnter: (event: ReactPointerEvent) => {
      own.onPointerEnter?.(event)
      onPointerEnter(event)
    },
    children,
  } as Record<string, unknown>)
}

function EagerTooltip({
  content,
  render = <span />,
  side = 'top',
  align,
  contentClassName,
  type,
  disabled,
  toggleable,
  delay = TOOLTIP_DELAY,
  closeDelay,
  onOpenChange,
  children,
  wake,
  ...trigger
}: TooltipProps & { wake: HoverWake | null }) {
  // The trigger a hover just woke picks that hover up, once.
  const [node, setNode] = useState<HTMLElement | null>(null)
  const replayed = useRef(false)
  useLayoutEffect(() => {
    if (!node || replayed.current) return
    replayed.current = true
    replayHover(node, wake)
  }, [node, wake])
  const target = wake ? withRef(render, setNode) : render
  return (
    <UiTooltip type={type} disabled={disabled} toggleable={toggleable} delay={delay} closeDelay={closeDelay} onOpenChange={onOpenChange}>
      <UiTooltipTrigger render={target} {...trigger}>
        {children}
      </UiTooltipTrigger>
      <TooltipBubble side={side} align={align} className={contentClassName}>
        {content}
      </TooltipBubble>
    </UiTooltip>
  )
}

/** Text cut with an ellipsis; hovering shows the whole text, but only when it doesn't fit. */
export function TruncatedText({ text, className }: { text: string; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null)
  return (
    <Tooltip
      type="label"
      content={text}
      onOpenChange={(open, details) => {
        const el = ref.current
        if (open && el && el.scrollWidth <= el.clientWidth) details.cancel()
      }}
      render={<span ref={ref} />}
      className={cn('block truncate', className)}
    >
      {text}
    </Tooltip>
  )
}
