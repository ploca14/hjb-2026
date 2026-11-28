import { Button as UiButton } from '@ui-sdk/react/button'
import { Check } from 'lucide-react'
import { Fragment } from 'react'
import { focusRing } from '../../components/ui/Button'
import { cn } from '../../lib/cn'

export type WizardStepState = 'done' | 'current' | 'next' | 'skipped' | 'error'

export type WizardStep = {
  id: string
  label: string
  state: WizardStepState
  /** Done steps (and steps already reached) can be opened again. */
  clickable: boolean
  current: boolean
  /** Small text under the label, like „nepovinný“. */
  note?: string
}

const marks: Record<WizardStepState, string> = {
  current: 'bg-action text-on-strong',
  done: 'bg-surface text-ink ring-1 ring-inset ring-ink',
  next: 'bg-surface text-muted ring-1 ring-inset ring-line-strong',
  skipped: 'bg-subtle text-muted',
  error: 'bg-warn text-on-strong',
}

const stateText: Record<WizardStepState, string> = {
  current: 'aktuální krok',
  done: 'hotovo',
  next: 'čeká',
  skipped: 'přeskočeno',
  error: 'obsahuje chybu',
}

function Mark({ index, state }: { index: number; state: WizardStepState }) {
  return (
    <span
      aria-hidden
      className={cn(
        'grid size-6 shrink-0 place-items-center rounded-full text-caption font-semibold tabular-nums transition-[background-color,color,box-shadow] duration-150 ease-out',
        marks[state],
      )}
    >
      {state === 'done' ? <Check size={14} strokeWidth={3} /> : state === 'error' ? '!' : state === 'skipped' ? '–' : index + 1}
    </span>
  )
}

/** Numbered steps of a wizard. The current step carries aria-current; done steps are buttons that go back to them. */
export function WizardStepper({ steps, onSelect, label = 'Kroky' }: { steps: WizardStep[]; onSelect: (id: string) => void; label?: string }) {
  return (
    <nav aria-label={label}>
      <ol className="m-0 flex list-none items-center gap-2 p-0">
        {steps.map((s, i) => {
          const inner = (
            <>
              <Mark index={i} state={s.state} />
              {/* The note hangs below the label so every step label stays on one baseline. */}
              <span className="relative flex min-w-0 flex-col items-start leading-none">
                <span
                  className={cn(
                    'text-small whitespace-nowrap',
                    !s.current && 'max-sm:sr-only',
                    s.state === 'error' ? 'font-medium text-warn' : s.state === 'done' || s.current ? 'text-ink' : 'text-muted',
                    s.current && 'font-semibold',
                  )}
                >
                  {s.label}
                </span>
                {s.note && <span className="absolute top-full left-0 mt-0.5 whitespace-nowrap max-sm:hidden text-label tracking-normal text-muted">{s.note}</span>}
              </span>
              <span className="sr-only">, {stateText[s.state]}</span>
            </>
          )
          return (
            <Fragment key={s.id}>
              {i > 0 && (
                <li aria-hidden className={cn('h-px min-w-3 flex-1', s.state === 'next' || s.state === 'skipped' ? 'bg-line' : 'bg-ink/40')} />
              )}
              <li className="flex shrink-0" aria-current={s.current ? 'step' : undefined}>
                {s.clickable ? (
                  <UiButton
                    onClick={() => onSelect(s.id)}
                    className={cn(
                      '-mx-1.5 -my-1 flex cursor-pointer items-center gap-2 rounded-md px-1.5 py-1 hover:bg-subtle',
                      'transition-[background-color] duration-150 ease-out',
                      focusRing,
                    )}
                  >
                    {inner}
                  </UiButton>
                ) : (
                  <span className="flex items-center gap-2">{inner}</span>
                )}
              </li>
            </Fragment>
          )
        })}
      </ol>
    </nav>
  )
}
