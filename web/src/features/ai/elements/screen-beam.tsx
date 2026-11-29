import { useReducedMotion } from 'motion/react'
import { BorderBeam } from 'border-beam'
import { aboveModals, popoverReset } from '../layer'
import { cn } from '../../../lib/cn'

/**
 * While the assistant works or thinks, the same warm halo as dictation (VoiceBeam) breathes around the edge of the
 * whole screen: the app is busy with something, even when the bar is out of sight or a dialog covers it. It sits in
 * the top layer above dialogs (the agent opens them) and never takes a click. `staticColors` keeps it MOÚ orange and
 * yellow: the library's hue shift drifts a screen-sized halo into blue. With reduced motion there's no halo; the
 * working bot in the bar still shows the state.
 */
export function ScreenBeam({ active }: { active: boolean }) {
  const reduce = useReducedMotion()
  return (
    <div ref={aboveModals} aria-hidden data-agent-hidden className={cn(popoverReset, 'pointer-events-none fixed inset-0 z-40')}>
      <BorderBeam
        active={active && !reduce}
        size="pulse-outside"
        colorVariant="sunset"
        theme="light"
        staticColors
        borderRadius={0}
        strength={1}
        className="size-full"
      >
        <div className="size-full" />
      </BorderBeam>
    </div>
  )
}
