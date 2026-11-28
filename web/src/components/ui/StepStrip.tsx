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

const stepTitle = (step: Step) =>
  `${step.shortCode}: ${step.isLate ? 'po termínu' : statusLabel[step.status]}${step.dueDate ? `, termín ${formatDate(step.dueDate)}` : ''}${step.assigneeName ? `, ${step.assigneeName}` : ''}`

function StepTip({ step }: { step: Step }) {
  const look = stepVisual(step)
  return (
    <span className="flex flex-col gap-0.5">
      <span className="font-semibold">
        {step.shortCode} · {STEP_NAMES[step.shortCode] ?? step.step}
      </span>
      <span className="flex items-start gap-1.5">
        <span aria-hidden className={cn('mt-[5px] size-1.5 shrink-0 rounded-full', dots[look])} />
        {meaning[look]}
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

const cellClass = (look: StepVisual, size: 'sm' | 'md') =>
  cn(
    'inline-flex items-center justify-center rounded-sm text-small tabular-nums',
    size === 'md' ? 'size-7' : 'size-6 text-caption',
    looks[look],
  )

/** A single cell with its own short label (no tooltip); strips share one tooltip, see StepStrip. */
export function StepCell({ step, size = 'md' }: { step: Step; size?: 'sm' | 'md' }) {
  const title = stepTitle(step)
  return (
    <span aria-label={title} className={cellClass(stepVisual(step), size)}>
      {step.shortCode}
    </span>
  )
}

type StripProps = { steps: Step[]; size?: 'sm' | 'md' }

const stripSteps = (steps: Step[]) =>
  STRIP_CODES.map((code) => steps.find((x) => x.shortCode === code)).filter((s): s is Step => s !== undefined)

/**
 * The five step cells. One tooltip per strip, shared by its cells (payload = the step): full name, status, due date
 * and assignee. Cells stay spans, so a table row or card gets no extra tab stops; their label has the same facts.
 * Lazy (see `useHoverWake`): plain cells until the pointer first enters the strip, so a board of 85 cards doesn't
 * mount 85 tooltip roots and 425 triggers. Memoized: the list's step arrays keep their identity between renders.
 */
export const StepStrip = memo(function StepStrip({ steps, size = 'md' }: StripProps) {
  const { awake, wake, onPointerEnter } = useHoverWake()
  if (awake) return <AwakeStrip steps={steps} size={size} wake={wake} />
  return (
    <div className="flex gap-1" onPointerEnter={onPointerEnter}>
      {stripSteps(steps).map((s) => (
        <span key={s.shortCode} aria-label={stepTitle(s)} className={cn(cellClass(stepVisual(s), size), 'cursor-default')}>
          {s.shortCode}
        </span>
      ))}
    </div>
  )
})

function AwakeStrip({ steps, size = 'md', wake }: StripProps & { wake: HoverWake | null }) {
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
      {stripSteps(steps).map((s) => (
        <TooltipTrigger
          key={s.shortCode}
          controller={tooltip}
          payload={s}
          render={<span data-step-cell="" />}
          aria-label={stepTitle(s)}
          className={cn(cellClass(stepVisual(s), size), 'cursor-default')}
        >
          {s.shortCode}
        </TooltipTrigger>
      ))}
      <TooltipRoot controller={tooltip} delay={TOOLTIP_DELAY}>
        <TooltipBubble>{(state) => (state.payload ? <StepTip step={state.payload as Step} /> : null)}</TooltipBubble>
      </TooltipRoot>
    </div>
  )
}
