import type { ReactNode } from 'react'
import { useReducedMotion } from 'motion/react'
import { BorderBeam } from 'border-beam'

/**
 * While dictation listens, a warm halo breathes around the whole AI card (assistant or widget builder), so it's plain
 * from across the room that the app is taking in speech. Warm only (orange, yellow), so it reads as MOÚ and never as
 * a status colour. With reduced motion there's no halo; the mic button still shows the state.
 */
export function VoiceBeam({ active, className, children }: { active: boolean; className?: string; children: ReactNode }) {
  const reduce = useReducedMotion()
  return (
    <BorderBeam
      active={active && !reduce}
      size="pulse-outside"
      colorVariant="sunset"
      theme="light"
      borderRadius={16}
      strength={1}
      className={className}
    >
      {children}
    </BorderBeam>
  )
}
