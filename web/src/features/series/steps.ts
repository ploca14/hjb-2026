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
  if (!me) return 'Nejste přihlášeni.'
  if (!me.permissions.includes(P.stepComplete)) return 'Nemáte oprávnění dokončovat kroky.'
  if (!responsibleRole) return `Krok „${stepLabel}“ dokončuje systém.`
  if (responsibleRole !== me.roleName && !me.permissions.includes(P.stepOverride))
    return `Krok „${stepLabel}“ dokončuje role ${roleLabel[responsibleRole] ?? responsibleRole}, vaše role je ${me.roleDisplayName}.`
  return null
}
