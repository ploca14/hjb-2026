import { useReducedMotion } from 'motion/react'
import { BorderBeam } from 'border-beam'
import { aboveModals, popoverReset } from '../layer'
import { cn } from '../../../lib/cn'

/**
 * While the assistant works or thinks, a beam runs around the edge of the whole screen: the app is busy with
 * something, even when the bar is out of sight or a dialog covers it. It sits in the top layer above dialogs (the agent
 * opens them) and never takes a click. With reduced motion there's no beam; the working bot in the bar still shows the
 * state.
 *
 * It's border-beam's card look ('md': a thin colored rim with a soft glow just inside it, sweeping round), not a
 * bloom over the page. That look is drawn in fixed px (glows about 70 × 40 px), sized for a card, so on a whole screen
 * it all but vanishes: the beam is laid out at a third of the screen and scaled up 3×. The light theme's layers are faint on our
 * light background, so they run at nearly full opacity, more saturated and not brightened (lighter colors vanish on a
 * light page): the beam has to be plain to see along the edge.
 */
export function ScreenBeam({ active }: { active: boolean }) {
  const reduce = useReducedMotion()
  return (
    <div
      ref={aboveModals}
      aria-hidden
      data-agent-hidden
      className={cn(popoverReset, 'pointer-events-none fixed inset-0 z-40 overflow-hidden')}
    >
      <div className="absolute top-0 left-0 h-1/3 w-1/3 origin-top-left scale-300">
        <BorderBeam
          active={active && !reduce}
          size="md"
          colorVariant="colorful"
          theme="light"
          borderRadius={0}
          saturation={2.5}
          brightness={1}
          className="size-full [--beam-bloom-opacity:2.9] [--beam-inner-opacity:3.8] [--beam-stroke-opacity:7]"
        >
          <div className="size-full" />
        </BorderBeam>
      </div>
    </div>
  )
}
