import type { AgentAction } from '@ui-sdk/react/agent'
import { uiAgent, type ActGuard } from './agent'
import { pendingIntake, type IntakeRowInfo } from './tools'

/**
 * „Import z CT“: the agent selects rows in „Vybrané záznamy“ and presses „Potvrdit vybrané“. The approval card lists
 * exactly the selected rows, and a row with a warning (a name that doesn't match the birth number, a series that
 * already exists) is held back once, so the agent confirms it only when the person named it. A row whose check failed
 * (the patient lookup errored or timed out), or a press when the rows can't be read at all, is never confirmed by the
 * agent: it says it couldn't check them and leaves them to the person.
 */
const GROUP = 'Vybrané záznamy'
const CONFIRM = /^Potvrdit vybrané$/

type Step = { ref?: unknown; action?: unknown; args?: unknown[] }

const pageEl = (ref: unknown) => uiAgent.snapshot().find((e) => e.ref === ref)
const groupNow = () => uiAgent.snapshot().find((e) => e.component === 'checkbox' && e.label === GROUP)
const asIds = (v: unknown) => (Array.isArray(v) ? v.map(String) : [])

/** The rows that will be selected once these steps ran: the group's value now, then every change the steps make. */
function selectionAfter(steps: Step[], rows: IntakeRowInfo[]) {
  const group = groupNow()
  let ids = new Set(asIds(group?.value))
  for (const s of steps) {
    const el = pageEl(s.ref)
    if (!el || el.component !== 'checkbox') continue
    if (el.label === GROUP && s.action === 'setValue') ids = new Set(asIds(s.args?.[0]))
    else if ((el.label === GROUP && s.action === 'setAll') || (el.label === 'Vybrat vše' && s.action === 'setChecked'))
      ids = s.args?.[0] === false ? new Set() : new Set(rows.map((r) => String(r.id)))
    else if (s.action === 'setChecked' && el.value != null) {
      if (s.args?.[0] === false) ids.delete(String(el.value))
      else ids.add(String(el.value))
    }
  }
  return rows.filter((r) => ids.has(String(r.id)))
}

const pressesConfirm = (steps: Step[]) =>
  steps.some((s) => s.action === 'press' && CONFIRM.test(String(s.args?.[0] ?? pageEl(s.ref)?.label ?? '')))

/** Rows with a warning the agent has already been told about; a repeated press with them goes through. */
const warned = new Set<number>()

/** What the agent hears when it can't check the rows: it presses nothing and tells the person. */
const CANT_CHECK =
  'Nic jsem nestiskl. Záznamy z CT se nepodařilo načíst a ověřit proti existujícím pacientům, takže nevím, jestli je potvrzení bezpečné. ' +
  'Nic nepotvrzuj: řekni uživateli, že jsi je nemohl ověřit, a ať je zkontroluje a potvrdí sám (nebo to zkusí znovu).'

export const intakeGuard: ActGuard = async (input) => {
  const steps = (input as { steps?: Step[] }).steps ?? []
  if (!window.location.pathname.startsWith('/import') || !pressesConfirm(steps)) return null
  let rows: IntakeRowInfo[]
  try {
    rows = await pendingIntake()
  } catch {
    // Not checked is not safe: a failed lookup holds the press back.
    return CANT_CHECK
  }
  const chosen = selectionAfter(steps, rows)
  if (!chosen.length) return 'Není vybraný žádný záznam. Nejdřív vyber řádky v „Vybrané záznamy“, pak stiskni „Potvrdit vybrané“.'
  const unchecked = chosen.filter((r) => r.unchecked)
  if (unchecked.length)
    return (
      `Nic jsem nestiskl. Tyto záznamy se nepodařilo ověřit proti existujícím pacientům: ${unchecked.map((r) => `${r.patient} ${r.course}`).join(', ')}. ` +
      'Ty nepotvrzuj, ani když je uživatel jmenoval: odškrtni je a řekni mu, že jsi je nemohl ověřit a ať je zkontroluje a potvrdí sám. ' +
      'Ostatní vybrané (pokud nějaké zbydou) potvrď stejným krokem bez nich.'
    )
  const risky = chosen.filter((r) => r.warnings.length && !warned.has(r.id))
  if (!risky.length) return null
  for (const r of risky) warned.add(r.id)
  const why = risky.map((r) => `${r.patient} ${r.course}: ${r.warnings.join(' ')}`).join(' | ')
  return (
    `Nic jsem nestiskl. Mezi vybranými jsou záznamy s upozorněním: ${why} ` +
    'Pokud je uživatel v této konverzaci výslovně nejmenoval k potvrzení, odškrtni je a potvrď jen ostatní (když žádné nezbudou, nic nepotvrzuj a vysvětli proč). ' +
    'Pokud je výslovně jmenoval, zopakuj stejný krok.'
  )
}

export function isIntakeConfirm(s: AgentAction) {
  return s.action === 'press' && window.location.pathname.startsWith('/import') && CONFIRM.test(String(s.args[0] ?? s.label ?? ''))
}

/** The approval card for „Potvrdit vybrané“: every selected row and what confirming it creates. */
export async function intakeConfirmText() {
  const ids = new Set(asIds(groupNow()?.value))
  let rows: IntakeRowInfo[] = []
  try {
    rows = (await pendingIntake()).filter((r) => ids.has(String(r.id)))
  } catch {
    // The card still says how many rows.
  }
  const n = rows.length || ids.size
  const noun = n === 1 ? 'záznam' : n >= 2 && n <= 4 ? 'záznamy' : 'záznamů'
  const detail = rows
    .map((r) => `${r.patient} ${r.course} (${r.proposal}${r.unchecked ? ', neověřeno' : r.warnings.length ? ', s upozorněním' : ''})`)
    .join(' · ')
  return { title: `Potvrdit import z CT: ${n} ${noun}`, detail }
}
