import { useSearch } from '@tanstack/react-router'
import { useMe } from '../../app/auth'

/** Přehled sérií shows the same series as a table or as a kanban board; the URL says which (?v=kanban). */
export type SeriesView = 'table' | 'kanban'

export const SERIES_VIEWS: { value: SeriesView; label: string }[] = [
  { value: 'table', label: 'Tabulka' },
  { value: 'kanban', label: 'Kanban' },
]

/** Stored preference ("overview" | "classic" | "kanban", API) → view. Only "kanban" opens the board. */
export const viewFromPreference = (pref: string | null | undefined): SeriesView => (pref === 'kanban' ? 'kanban' : 'table')

/** View → stored preference; the table is saved as "classic" so older values stay valid. */
export const preferenceFromView = (view: SeriesView) => (view === 'kanban' ? 'kanban' : 'classic')

/** The view in the URL, or the user's preference when the URL doesn't say. */
export function useSeriesView(): SeriesView {
  const v = useSearch({ strict: false, select: (s: { v?: SeriesView }) => s.v })
  const { data: me } = useMe()
  return v ?? viewFromPreference(me?.preferredView)
}
