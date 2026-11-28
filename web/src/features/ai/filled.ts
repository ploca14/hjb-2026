import { elementOf } from '@ui-sdk/react/observe'
import { actForPerson, agentActing, uiAgent } from './agent'

/**
 * The fields the agent filled that nobody has saved yet, each with the value it had before, so the person can see
 * them (FilledFields) and put back one or all. UI SDK's history can only undo a whole source, so this keeps its own
 * record per field. A record goes away when the person changes the field, puts it back, approves the save (the
 * approval card) or the field leaves the page. Nothing here can undo a save.
 */
export type FilledField = { id: string; ref: string; key: 'value' | 'checked'; label: string; original: unknown }

/** Form controls; filters, tabs, menus and tables are moving around, not filling in. */
const FILLABLE = new Set([
  'input', 'textarea', 'number-input', 'date-input', 'date-picker', 'time-input', 'select', 'combobox', 'autocomplete',
  'checkbox', 'switch', 'radio', 'radio-group', 'segmented-control',
])

let records: FilledField[] = []
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((l) => l())
const set = (next: FilledField[]) => {
  records = next
  emit()
}

/** Fields being put back right now: their change comes from the bridge as "agent" but is the person's. */
const restoring = new Set<string>()
/** Controls whose save the person just approved („Řešitel kroku …“ saves on change): their next change is saved. */
const committed = new Map<string, number>()

const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a ?? null) === JSON.stringify(b ?? null) || (empty(a) && empty(b))
const empty = (v: unknown) => v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0)

/** A field inside a form or a dialog, not in the assistant's own UI. */
function fillable(ref: string, component: string) {
  if (!FILLABLE.has(component)) return false
  const el = elementOf(ref)
  return !!el && !!el.closest('form, [role=dialog]') && !el.closest('[data-agent-hidden], [data-ai-bar]')
}

uiAgent.subscribe((c) => {
  if (c.key !== 'value' && c.key !== 'checked') return
  const id = `${c.ref}:${c.key}`
  if (restoring.has(id)) return
  const byAgent = c.source === 'agent' || agentActing()
  const known = records.find((r) => r.id === id)
  if (!byAgent || (committed.get(c.ref) ?? 0) > Date.now()) {
    // The person (or a save) changed it: it's theirs now, nothing to point at.
    if (known) set(records.filter((r) => r !== known))
    return
  }
  if (known) {
    // Back where it started: nothing filled any more.
    if (same(c.value, known.original)) set(records.filter((r) => r !== known))
    return
  }
  if (same(c.value, c.previous) || !fillable(c.ref, c.component)) return
  set([...records, { id, ref: c.ref, key: c.key, label: c.label ?? c.component, original: c.previous }])
})

const show = (v: unknown) => (empty(v) ? 'prázdné' : `„${Array.isArray(v) ? v.join(', ') : String(v)}“`)

async function putBack(list: FilledField[]) {
  if (!list.length) return
  list.forEach((r) => restoring.add(r.id))
  set(records.filter((r) => !list.includes(r)))
  try {
    // Newest first: a later field can depend on an earlier one (Typ pacienta decides which fields exist).
    for (const r of [...list].reverse()) {
      if (!elementOf(r.ref)) continue
      const actions = uiAgent.snapshot().find((e) => e.ref === r.ref)?.actions ?? []
      const step =
        r.key === 'checked'
          ? { ref: r.ref, action: 'setChecked', args: [!!r.original] }
          : empty(r.original) && actions.includes('clear')
            ? { ref: r.ref, action: 'clear' }
            : { ref: r.ref, action: 'setValue', args: [r.original ?? ''] }
      await actForPerson([step], `${r.label}: uživatel vrátil hodnotu vyplněnou asistentem na ${show(r.original)}`)
    }
  } finally {
    // The bridge reports changes a moment later; keep ignoring them until then.
    setTimeout(() => list.forEach((r) => restoring.delete(r.id)), 400)
  }
}

export const filled = {
  list: () => records,
  subscribe(listener: () => void) {
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
    }
  },
  /** Called when the person puts something back, before it happens (the bar stops a running turn). */
  onPersonUndo: null as ((what: string) => void) | null,
  /** The × on one field: only that field goes back to what it had before the agent. */
  async undo(id: string) {
    const r = records.find((x) => x.id === id)
    if (!r) return
    filled.onPersonUndo?.(`vrácení pole „${r.label}“`)
    await putBack([r])
  },
  /** „Zrušit vyplněné asistentem“: every field the agent filled and nobody saved. */
  async undoAll() {
    if (!records.length) return
    filled.onPersonUndo?.('zrušení všeho, co asistent vyplnil')
    await putBack(records)
  },
  /**
   * The person approved a save on `ref`: what the agent filled in the same form is saved with it (or about to be),
   * so it isn't the agent's suggestion any more. A control that saves on change takes its value just after this.
   */
  committed(ref: string, el: Element | null) {
    committed.set(ref, Date.now() + 2000)
    const scope = el?.closest('form, [role=dialog]')
    set(scope ? records.filter((r) => !scope.contains(elementOf(r.ref))) : [])
  },
  /** A field left the page (a closed dialog, the next wizard step). */
  drop(id: string) {
    if (records.some((r) => r.id === id)) set(records.filter((r) => r.id !== id))
  },
  /** „Nová konverzace“: forget the records; the page stays as it is. */
  clear() {
    if (records.length) set([])
  },
}
