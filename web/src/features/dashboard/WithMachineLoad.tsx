import type { ReactNode } from 'react'
import { useMachineSuggestion, type Suggestion } from './forecast'

/**
 * The machine suggestion for one course, as a render prop: each course of a form has its own technique (course length)
 * and so its own numbers, and a hook can't run per item of a list.
 */
export function WithMachineLoad({
  startDate,
  ctSimulationDate,
  techniqueId,
  children,
}: {
  startDate?: string | null
  ctSimulationDate?: string | null
  techniqueId?: string | null
  children: (suggestion: Suggestion | undefined) => ReactNode
}) {
  const { data } = useMachineSuggestion({ startDate, ctSimulationDate, techniqueId })
  return <>{children(data)}</>
}
