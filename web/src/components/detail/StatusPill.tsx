import { AnimatePresence, motion } from 'motion/react'
import { Pill, type PillTone } from '../ui/Pill'
import { stepStateLabel, type StepState } from './stepState'

const tone: Record<StepState, PillTone> = {
  done: 'ok',
  current: 'brand',
  late: 'warn',
  pending: 'outline',
  na: 'neutral',
}

export function StatusPill({ state }: { state: StepState }) {
  return (
    <span className="inline-grid">
      <AnimatePresence initial={false} mode="popLayout">
        <motion.span
          key={state}
          className="col-start-1 row-start-1"
          initial={{ opacity: 0, y: 6, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: -6, scale: 0.96 }}
          transition={{ duration: 0.22, ease: [0.23, 1, 0.32, 1] }}
        >
          <Pill tone={tone[state]}>{stepStateLabel[state]}</Pill>
        </motion.span>
      </AnimatePresence>
    </span>
  )
}
