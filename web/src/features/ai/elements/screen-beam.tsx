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
 * it all but vanishes: the beam is laid out at 2/5 of the screen and scaled up 2.5×, and its layers are made stronger, as
 * the light theme's are faint on our light background.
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
      <div className="absolute top-0 left-0 h-2/5 w-2/5 origin-top-left scale-250">
        <BorderBeam
          active={active && !reduce}
          size="md"
          colorVariant="colorful"
          theme="light"
          borderRadius={0}
          className="size-full [--beam-bloom-opacity:2.5] [--beam-inner-opacity:3.5] [--beam-stroke-opacity:7]"
        >
          <div className="size-full" />
        </BorderBeam>
      </div>
    </div>
  )
}
