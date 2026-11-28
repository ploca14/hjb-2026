import type { Schemas } from '../../app/api'
import { cn } from '../../lib/cn'
import { formatDate } from '../../ui/format'

type Step = Schemas['StepSummaryDto']

/** The strip on cards and rows (CONTRACTS § 2): S, K, P, O, V. */
export const STRIP_CODES = ['S', 'K', 'P', 'O', 'V'] as const

const statusLabel: Record<Schemas['StepStatus'], string> = {
  Done: 'hotovo',
  Open: 'aktuální',
  Pending: 'čeká',
  NotApplicable: 'neuplatní se',
}

export type StepVisual = 'done' | 'current' | 'late' | 'pending' | 'na'

export const stepVisual = (s: Step): StepVisual =>
  s.status === 'NotApplicable' ? 'na' : s.status === 'Done' ? 'done' : s.status === 'Open' ? (s.isLate ? 'late' : 'current') : 'pending'

/** Figma "StepCell": done = green tint, current = orange (the one "where it is now"), late = warn, pending = outlined, n/a = grey letter. */
const looks: Record<StepVisual, string> = {
  done: 'bg-ok-bg text-ink',
  current: 'bg-brand font-semibold text-on-strong',
  late: 'bg-warn font-semibold text-on-strong',
  pending: 'bg-surface text-ink ring-1 ring-inset ring-line-strong',
  na: 'bg-surface text-muted ring-1 ring-inset ring-line',
}

export function StepCell({ step, size = 'md' }: { step: Step; size?: 'sm' | 'md' }) {
  const look = stepVisual(step)
  const title = `${step.shortCode}: ${step.isLate ? 'po termínu' : statusLabel[step.status]}${step.dueDate ? `, termín ${formatDate(step.dueDate)}` : ''}${step.assigneeName ? `, ${step.assigneeName}` : ''}`
  return (
    <span
      title={title}
      aria-label={title}
      className={cn(
        'inline-flex items-center justify-center rounded-sm text-small tabular-nums',
        size === 'md' ? 'size-7' : 'size-6 text-caption',
        looks[look],
      )}
    >
      {step.shortCode}
    </span>
  )
}

export function StepStrip({ steps, size }: { steps: Step[]; size?: 'sm' | 'md' }) {
  return (
    <div className="flex gap-1">
      {STRIP_CODES.map((code) => {
        const s = steps.find((x) => x.shortCode === code)
        return s ? <StepCell key={code} step={s} size={size} /> : null
      })}
    </div>
  )
}
