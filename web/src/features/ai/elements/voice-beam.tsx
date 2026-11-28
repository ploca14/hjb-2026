import type { ReactNode } from 'react'
import { useReducedMotion } from 'motion/react'
import { BorderBeam } from 'border-beam'

/**
 * While dictation listens, a warm glow travels around the whole AI card (assistant or widget builder), so it's plain
 * from across the room that the app is taking in speech. Warm only (orange, yellow), so it reads as MOÚ and never as
 * a status colour. With reduced motion there's no glow; the mic button still shows the state.
 */
export function VoiceBeam({ active, className, children }: { active: boolean; className?: string; children: ReactNode }) {
  const reduce = useReducedMotion()
  return (
    <BorderBeam
      active={active && !reduce}
      size="md"
      colorVariant="sunset"
      theme="light"
      borderRadius={16}
      strength={1}
      brightness={1.7}
      saturation={1.6}
      glowSize={1.8}
      className={className}
    >
      {children}
    </BorderBeam>
  )
}
