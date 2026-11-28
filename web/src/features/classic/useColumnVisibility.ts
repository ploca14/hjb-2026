import { useEffect, useState } from 'react'
import type { SeriesColumn } from './columns'

/** v2: Staženo and Archiv became default columns (AC-SCR-01); choices stored before that start over. */
const STORAGE_KEY = 'fabled.seriesTable.columns.v2'

type Visibility = Record<string, boolean>

function readStored(): Visibility {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    const parsed: unknown = raw ? JSON.parse(raw) : null
    return parsed && typeof parsed === 'object' ? (parsed as Visibility) : {}
  } catch {
    return {}
  }
}

/** Which optional columns show. Only the user's own choices are stored, so new defaults still reach them. */
export function useColumnVisibility(columns: SeriesColumn[]) {
  const [stored, setStored] = useState<Visibility>(readStored)
  const isVisible = (c: SeriesColumn) => c.locked || (stored[c.id] ?? c.defaultVisible)
  // Two toggles in one tick must both land, so the update is functional and storage follows the state.
  const setVisible = (id: string, visible: boolean) => setStored((prev) => ({ ...prev, [id]: visible }))
  const reset = () => setStored({})
  useEffect(() => {
    try {
      if (Object.keys(stored).length > 0) localStorage.setItem(STORAGE_KEY, JSON.stringify(stored))
      else localStorage.removeItem(STORAGE_KEY)
    } catch {
      // Private mode or blocked storage: the choice lasts until reload.
    }
  }, [stored])
  return { visible: columns.filter(isVisible), isVisible, setVisible, reset, customised: Object.keys(stored).length > 0 }
}
