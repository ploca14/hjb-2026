import type { Schemas } from '../../app/api'
import { memo, useLayoutEffect, useRef, useState } from 'react'
import { cn } from '../../lib/cn'
import { formatDate } from '../../ui/format'
import { replayHover, useHoverWake, type HoverWake } from './hoverWake'
import { createTooltipController, TOOLTIP_DELAY, TooltipBubble, TooltipRoot, TooltipTrigger } from './Tooltip'

type Step = Schemas['StepSummaryDto']

/** The strip on cards and rows (CONTRACTS § 2): S, K, P, O, V. */
export const STRIP_CODES = ['S', 'K', 'P', 'O', 'V'] as const

const statusLabel: Record<Schemas['StepStatus'], string> = {
  Done: 'hotovo',
  Open: 'aktuální',
  Pending: 'čeká',
  NotApplicable: 'nevztahuje se',
}

const STEP_NAMES: Record<string, string> = {
  S: 'Stažení dat',
  K: 'Konturace',
  P: 'Plánování',
  O: 'Ověření (QA)',
  V: 'Zadání do R&V (OVS)',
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

const meaning: Record<StepVisual, string> = {
  done: 'Hotovo',
  current: 'Aktuální krok, série je teď tady',
  late: 'Po termínu: termín minul a krok není hotový',
  pending: 'Čeká, až budou hotové předchozí kroky',
  na: 'Nevztahuje se na tuto sérii',
}

/** Dot in the bubble, same colour language as the cell. */
const dots: Record<StepVisual, string> = {
  done: 'bg-ok',
  current: 'bg-brand',
  late: 'bg-warn',
  pending: 'bg-line-strong',
  na: 'bg-muted',
}

const stepTitle = (step: Step, qaHint?: string | null) =>
  `${step.shortCode}: ${qaHint ?? (step.isLate ? 'po termínu' : statusLabel[step.status])}${step.dueDate ? `, termín ${formatDate(step.dueDate)}` : ''}${step.assigneeName ? `, ${step.assigneeName}` : ''}`

function StepTip({ step, qaHint }: { step: Step; qaHint?: string | null }) {
  const look = stepVisual(step)
  return (
    <span className="flex flex-col gap-0.5">
      <span className="font-semibold">
        {step.shortCode} · {STEP_NAMES[step.shortCode] ?? step.step}
      </span>
      <span className="flex items-start gap-1.5">
        <span aria-hidden className={cn('mt-[5px] size-1.5 shrink-0 rounded-full', dots[look])} />
        {qaHint ?? meaning[look]}
      </span>
      {look !== 'na' && (
        <>
          <span className="text-on-strong/75">Termín: {step.dueDate ? formatDate(step.dueDate) : 'není určen'}</span>
          <span className="text-on-strong/75">Řešitel: {step.assigneeName ?? 'nepřiřazen'}</span>
        </>
      )}
    </span>
  )
}

const cellClass = (look: StepVisual, size: 'sm' | 'md', mark?: QaMark | null) =>
  cn(
    'relative inline-flex items-center justify-center rounded-sm text-small tabular-nums',
    size === 'md' ? 'size-7' : 'size-6 text-caption',
    looks[look],
    mark === 'not-required' && 'line-through decoration-muted',
  )

/** The warn dot on an O cell whose QA can't be told yet (no technique). */
const WarnDot = () => <span aria-hidden className="absolute -top-0.5 -right-0.5 size-2 rounded-full bg-warn ring-2 ring-surface" />

/** A single cell with its own short label (no tooltip); strips share one tooltip, see StepStrip. */
export function StepCell({ step, size = 'md' }: { step: Step; size?: 'sm' | 'md' }) {
  const title = stepTitle(step)
  return (
    <span aria-label={title} className={cellClass(stepVisual(step), size)}>
      {step.shortCode}
    </span>
  )
}

/** What QA means for this series, shown on the O cell: not required (struck through) or unknown (warn dot). */
type QaMark = 'not-required' | 'unknown'
type StripProps = { steps: Step[]; size?: 'sm' | 'md'; qa?: QaMark | null; qaHint?: string | null }

const stripSteps = (steps: Step[]) =>
  STRIP_CODES.map((code) => steps.find((x) => x.shortCode === code)).filter((s): s is Step => s !== undefined)

/**
 * The five step cells. One tooltip per strip, shared by its cells (payload = the step): full name, status, due date
 * and assignee. Cells stay spans, so a table row or card gets no extra tab stops; their label has the same facts.
 * Lazy (see `useHoverWake`): plain cells until the pointer first enters the strip, so a board of 85 cards doesn't
 * mount 85 tooltip roots and 425 triggers. Memoized: the list's step arrays keep their identity between renders.
 */
export const StepStrip = memo(function StepStrip({ steps, size = 'md', qa = null, qaHint = null }: StripProps) {
  const { awake, wake, onPointerEnter } = useHoverWake()
  if (awake) return <AwakeStrip steps={steps} size={size} wake={wake} qa={qa} qaHint={qaHint} />
  return (
    <div className="flex gap-1" onPointerEnter={onPointerEnter}>
      {stripSteps(steps).map((s) => {
        const mark = s.shortCode === 'O' ? qa : null
        return (
          <span key={s.shortCode} aria-label={stepTitle(s, mark ? qaHint : null)} className={cn(cellClass(stepVisual(s), size, mark), 'cursor-default')}>
            {s.shortCode}
            {mark === 'unknown' && <WarnDot />}
          </span>
        )
      })}
    </div>
  )
})

function AwakeStrip({ steps, size = 'md', wake, qa = null, qaHint = null }: StripProps & { wake: HoverWake | null }) {
  const [tooltip] = useState(() => createTooltipController<Step>())
  const strip = useRef<HTMLDivElement>(null)
  // The cell the waking hover was over gets that hover again, so its tooltip opens without another move.
  useLayoutEffect(() => {
    if (!wake || !strip.current) return
    const cell = strip.current.ownerDocument.elementFromPoint(wake.clientX, wake.clientY)?.closest('[data-step-cell]')
    if (cell && strip.current.contains(cell)) replayHover(cell, wake)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return (
    <div ref={strip} className="flex gap-1">
      {stripSteps(steps).map((s) => {
        const mark = s.shortCode === 'O' ? qa : null
        return (
          <TooltipTrigger
            key={s.shortCode}
            controller={tooltip}
            payload={s}
            render={<span data-step-cell="" />}
            aria-label={stepTitle(s, mark ? qaHint : null)}
            className={cn(cellClass(stepVisual(s), size, mark), 'cursor-default')}
          >
            {s.shortCode}
            {mark === 'unknown' && <WarnDot />}
          </TooltipTrigger>
        )
      })}
      <TooltipRoot controller={tooltip} delay={TOOLTIP_DELAY}>
        <TooltipBubble>
          {(state) => {
            const step = state.payload as Step | undefined
            return step ? <StepTip step={step} qaHint={step.shortCode === 'O' && qa ? qaHint : null} /> : null
          }}
        </TooltipBubble>
      </TooltipRoot>
    </div>
  )
}
