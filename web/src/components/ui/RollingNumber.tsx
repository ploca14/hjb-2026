import { AnimatePresence, motion, useReducedMotion, type Variants } from 'motion/react'
import { useState } from 'react'
import { cn } from '../../lib/cn'
import { numberRoll } from './motion'

const variants: Variants = {
  enter: ({ dir, still }: Custom) => ({ y: still ? 0 : `${dir * 55}%`, opacity: 0 }),
  shown: { y: 0, opacity: 1 },
  exit: ({ dir, still }: Custom) => ({ y: still ? 0 : `${dir * -55}%`, opacity: 0 }),
}

type Custom = { dir: 1 | -1; still: boolean }

export type RollingNumberProps = {
  value: number | string
  className?: string
}

/**
 * Shows a value that rolls up when it grows and down when it shrinks (crossfade only with reduced motion).
 * Digits are tabular, so equal-length values keep the same width.
 */
export function RollingNumber({ value, className }: RollingNumberProps) {
  const still = useReducedMotion() ?? false
  const [last, setLast] = useState({ value, dir: 1 as 1 | -1 })
  if (last.value !== value) {
    const grew = typeof value === 'number' && typeof last.value === 'number' ? value >= last.value : true
    setLast({ value, dir: grew ? 1 : -1 })
  }
  const custom: Custom = { dir: last.dir, still }

  return (
    <span className={cn('relative inline-flex overflow-hidden tabular-nums', className)}>
      {/* The animated copies are hidden from assistive tech, so a screen reader or agent never reads two values mid-roll. */}
      <span className="sr-only">{value}</span>
      <AnimatePresence mode="popLayout" initial={false} custom={custom}>
        <motion.span
          key={String(value)}
          aria-hidden
          custom={custom}
          variants={variants}
          initial="enter"
          animate="shown"
          exit="exit"
          transition={numberRoll}
          className="inline-block"
        >
          {value}
        </motion.span>
      </AnimatePresence>
    </span>
  )
}
