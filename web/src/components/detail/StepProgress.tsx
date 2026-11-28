import type { Schemas } from '../../app/api'
import { cn } from '../../lib/cn'
import { formatDateShort } from '../../ui/format'
import { chipLook, stepState, stepStateLabel, type StepState } from './stepState'

type Step = Schemas['StepDto']

type Stage = {
  step: Step['step']
  code: string
  label: string
  state: StepState
  note: string
}

const rank: Record<StepState, number> = { late: 0, current: 1, pending: 2, done: 3, na: 4 }

/** One stage per workflow step; course-scoped steps (Ověření per course) fold into the most urgent of them. */
function stages(steps: Step[]): Stage[] {
  const groups = new Map<Step['step'], Step[]>()
  for (const s of [...steps].sort((a, b) => a.order - b.order)) groups.set(s.step, [...(groups.get(s.step) ?? []), s])
  return [...groups.values()].map((group) => {
    const lead = [...group].sort((a, b) => rank[stepState(a)] - rank[stepState(b)])[0]!
    const state = stepState(lead)
    const note =
      state === 'done'
        ? lead.completedAt
          ? `hotovo ${formatDateShort(lead.completedAt)}`
          : 'hotovo'
        : state === 'na'
          ? 'neuplatní se'
          : [lead.assigneeName ?? (lead.responsibleRole ? 'nepřiřazeno' : 'systém'), lead.dueDate && `do ${formatDateShort(lead.dueDate)}`]
              .filter(Boolean)
              .join(' · ')
    return { step: lead.step, code: lead.shortCode, label: lead.displayName, state, note }
  })
}

/** The big S K P O V Z strip in the series header: where the series is and who holds each stage. */
export function StepProgress({ steps }: { steps: Step[] }) {
  const list = stages(steps)
  return (
    <ol aria-label="Průběh série" className="m-0 grid list-none gap-1.5 p-0" style={{ gridTemplateColumns: `repeat(${list.length}, minmax(0, 1fr))` }}>
      {list.map((s) => (
        <li
          key={s.step}
          aria-label={s.state === 'done' || s.state === 'na' ? `${s.label}: ${s.note}` : `${s.label}: ${stepStateLabel[s.state].toLowerCase()}, ${s.note}`}
          className={cn(
            'flex min-w-0 flex-col gap-1.5 rounded-md p-2.5 transition-colors duration-300 ease-(--ease-out) motion-reduce:transition-none',
            s.state === 'current' || s.state === 'late' ? 'bg-surface ring-1 ring-inset ring-line-strong' : 'bg-canvas',
          )}
        >
          <div className="flex items-center gap-2">
            <span
              aria-hidden
              className={cn(
                'inline-flex size-7 shrink-0 items-center justify-center rounded-sm text-small tabular-nums transition-colors duration-300 ease-(--ease-out) motion-reduce:transition-none',
                chipLook[s.state],
              )}
            >
              {s.code}
            </span>
            <span aria-hidden className={cn('truncate text-small font-medium', s.state === 'na' ? 'text-muted' : 'text-ink')}>
              {s.label}
            </span>
          </div>
          <span aria-hidden className={cn('truncate text-caption', s.state === 'late' ? 'font-semibold text-warn' : 'text-muted')} title={s.note}>
            {s.note}
          </span>
        </li>
      ))}
    </ol>
  )
}
