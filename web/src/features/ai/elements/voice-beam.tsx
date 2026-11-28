import type { ReactNode } from 'react'
import { useReducedMotion } from 'motion/react'
import { BorderBeam } from 'border-beam'

/**
 * While dictation listens, a warm glow travels around the prompt box, so it's plain from across the room that the
 * app is taking in speech, in the assistant and in the widget builder alike. Warm only (orange, yellow), so it reads
 * as MOÚ and never as a status colour. With reduced motion there's no glow; the mic button still shows the state.
 */
export function VoiceBeam({ active, children }: { active: boolean; children: ReactNode }) {
  const reduce = useReducedMotion()
  return (
    <BorderBeam active={active && !reduce} size="md" colorVariant="sunset" theme="light" strength={0.8} className="block w-full">
      {children}
    </BorderBeam>
  )
}
