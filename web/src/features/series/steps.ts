import type { Schemas } from '../../app/api'
import type { Me } from '../../app/auth'
import { P } from '../../app/permissions'
import { roleLabel } from '../../ui/format'

/** The strip on Přehled sérií (CONTRACTS § 2): S, K, P, O, V. */
export const STRIP_CODES = ['S', 'K', 'P', 'O', 'V']

/** Kanban columns / step labels when lookups are not loaded yet. */
export const STEP_LABELS: Record<Schemas['WorkflowStep'], string> = {
  CtSimulation: 'CT simulace',
  DataDownload: 'Stažení dat',
  Contouring: 'Konturace',
  Planning: 'Plánování',
  Verification: 'Ověření (QA)',
  RecordAndVerify: 'Zadání do R&V (OVS)',
  Start: 'Zahájení',
}

/** Null when the user may complete a step of that role, otherwise the Czech reason. */
export function completeRefusal(me: Me | null | undefined, responsibleRole: string | null, stepLabel: string): string | null {
  return stepActionRefusal(me, responsibleRole, stepLabel, 'complete')
}

/** Null when the user may return a done step of that role (same rule as completing it), otherwise the Czech reason. */
export function reopenRefusal(me: Me | null | undefined, responsibleRole: string | null, stepLabel: string): string | null {
  return stepActionRefusal(me, responsibleRole, stepLabel, 'reopen')
}

function stepActionRefusal(me: Me | null | undefined, responsibleRole: string | null, stepLabel: string, action: 'complete' | 'reopen'): string | null {
  const reopen = action === 'reopen'
  if (!me) return 'Nejste přihlášeni.'
  if (!me.permissions.includes(P.stepComplete)) return reopen ? 'Nemáte oprávnění vracet kroky.' : 'Nemáte oprávnění dokončovat kroky.'
  if (!responsibleRole) return reopen ? `Krok „${stepLabel}“ vede systém, vrátit ho nelze.` : `Krok „${stepLabel}“ dokončuje systém.`
  if (responsibleRole !== me.roleName && !me.permissions.includes(P.stepOverride))
    return `Krok „${stepLabel}“ ${reopen ? 'vrací' : 'dokončuje'} role ${roleLabel[responsibleRole] ?? responsibleRole}, vaše role je ${me.roleDisplayName}.`
  return null
}

/** A step of the detail that „Vrátit zpět“ applies to: done, not the system's, and no step after it is done. */
export function isReopenable(steps: Schemas['StepDto'][], st: Schemas['StepDto']): boolean {
  return st.status === 'Done' && !!st.responsibleRole && !steps.some((x) => x.status === 'Done' && x.order > st.order)
}
