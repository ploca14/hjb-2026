import { useState } from 'react'
import { Link } from '@tanstack/react-router'
import { ArrowRight, Ban, Check, CircleCheck, ClipboardCheck, TriangleAlert } from 'lucide-react'
import { ApiError } from '../../app/api'
import { useHasPermission } from '../../app/auth'
import { P } from '../../app/permissions'
import { Button } from '../../components/ui/Button'
import { useAssignStep, useCompleteStep } from '../series/queries'
import { Confirmation, ConfirmationActions, ConfirmationOutcome, ConfirmationRequest } from './elements/confirmation'
import type { Proposal } from './tools'

export type Decision = 'accepted' | 'rejected'

function lower(s: string) {
  return s.charAt(0).toLowerCase() + s.slice(1)
}

/** "Konturace" → "konturaci" (what you complete or assign); the other step names don't change. */
function object(stepName: string) {
  return lower(stepName).replace(/ce$/, 'ci')
}

/** Human-readable summary of what the proposal does, also sent back to the model as the outcome. */
export function describe(p: Proposal) {
  if (p.action === 'assign') return `${p.stepName}: řešitel ${p.assigneeName}`
  return p.assigneeName && p.nextStepName
    ? `${p.stepName}: hotovo, ${lower(p.nextStepName)} převezme ${p.assigneeName}`
    : `${p.stepName}: hotovo`
}

/**
 * The agent proposes, the person decides. Potvrdit runs the same core mutation as the button on the series page,
 * so permissions, history, e-mails and the ARIA notice behave exactly as if the change was made by hand.
 */
export function ProposalCard({
  proposal: p,
  onDecided,
}: {
  proposal: Proposal
  onDecided: (d: Decision, summary: string) => void
}) {
  const has = useHasPermission()
  const complete = useCompleteStep()
  const assign = useAssignStep()
  const [state, setState] = useState<'pending' | Decision>('pending')
  const [error, setError] = useState<string | null>(null)
  const allowed = has(p.action === 'complete' ? P.stepComplete : P.seriesAssign)

  const seriesLink = (
    <Link
      to="/series/$id"
      params={{ id: String(p.seriesId) }}
      className="text-inherit underline decoration-line-strong underline-offset-2 hover:decoration-ink"
    >
      {p.patient} {p.series}
    </Link>
  )

  async function confirm() {
    setError(null)
    try {
      if (p.action === 'complete')
        await complete.mutateAsync({
          stepId: p.stepId,
          nextAssigneeUserId: p.assigneeId,
        })
      else
        await assign.mutateAsync({
          stepId: p.stepId,
          assigneeUserId: p.assigneeId,
        })
      setState('accepted')
      onDecided('accepted', describe(p))
    } catch (e) {
      setError(e instanceof ApiError ? (e.detail ?? e.message) : 'Změnu se nepodařilo uložit.')
    }
  }

  function reject() {
    setState('rejected')
    onDecided('rejected', describe(p))
  }

  if (state === 'accepted')
    return (
      <Confirmation state="accepted">
        <ConfirmationOutcome icon={CircleCheck}>
          <span className="text-ink">Uloženo.</span> {describe(p)} · {seriesLink}{' '}
          <Link
            to="/series/$id"
            params={{ id: String(p.seriesId) }}
            className="inline-flex items-center gap-0.5 whitespace-nowrap text-muted no-underline hover:text-ink"
          >
            Otevřít sérii <ArrowRight size={13} strokeWidth={1.75} aria-hidden />
          </Link>
        </ConfirmationOutcome>
      </Confirmation>
    )

  if (state === 'rejected')
    return (
      <Confirmation state="rejected">
        <ConfirmationOutcome icon={Ban}>
          Zrušeno, nic se nezměnilo. ({describe(p)} · {seriesLink})
        </ConfirmationOutcome>
      </Confirmation>
    )

  return (
    <Confirmation state="pending">
      <ConfirmationRequest
        icon={ClipboardCheck}
        label="Návrh ke schválení"
        title={
          p.action === 'complete' ? (
            <>
              Dokončit {object(p.stepName)} · {seriesLink}
            </>
          ) : (
            <>
              Přiřadit {object(p.stepName)} · {seriesLink}
            </>
          )
        }
      >
        {p.action === 'complete'
          ? p.assigneeName && p.nextStepName
            ? `${p.nextStepName} převezme ${p.assigneeName}.`
            : 'Další krok zůstane bez řešitele.'
          : `Řešitel: ${p.assigneeName}.`}
      </ConfirmationRequest>
      {error && (
        <ConfirmationOutcome icon={TriangleAlert} tone="warn">
          {error}
        </ConfirmationOutcome>
      )}
      {!allowed && (
        <ConfirmationOutcome icon={TriangleAlert} tone="warn">
          Na tuto změnu nemáte oprávnění.
        </ConfirmationOutcome>
      )}
      <ConfirmationActions>
        <Button size="sm" icon={Check} onClick={confirm} disabled={!allowed}>
          Potvrdit
        </Button>
        <Button size="sm" variant="ghost" onClick={reject}>
          Zrušit
        </Button>
      </ConfirmationActions>
    </Confirmation>
  )
}
