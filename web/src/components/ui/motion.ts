import type { Transition } from 'motion/react'

/** The house ease-out, the same curve as the CSS `--ease-out` token (`ease-out` utility) in index.css. */
export const easeOut = [0.23, 1, 0.32, 1] as const

/** Indicator that moves between options (chips, segmented control): quick, no overshoot. */
export const indicatorSpring: Transition = { type: 'spring', duration: 0.3, bounce: 0 }

/** A number that changes in place (chip counts, KPI values). */
export const numberRoll: Transition = { duration: 0.18, ease: easeOut }
