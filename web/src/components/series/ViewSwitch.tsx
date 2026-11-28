import { useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { SquareKanban, Table2 } from 'lucide-react'
import { $api } from '../../app/api'
import type { Me } from '../../app/auth'
import { preferenceFromView, SERIES_VIEWS, useSeriesView, type SeriesView } from '../../features/series/views'
import { SegmentedControl } from '../ui/SegmentedControl'

const icons = { table: Table2, kanban: SquareKanban } as const

const options = SERIES_VIEWS.map((v) => ({ ...v, icon: icons[v.value] }))

/**
 * Tabulka | Kanban on Přehled sérií, in the page header left of the actions (Figma ViewSwitch): a grey track with a
 * white pill, so it reads as a choice of view and never as one more black filter chip. Writes ?v= (absent = table) and
 * saves the choice as the user's default view (PUT /api/auth/me/preferences). The cached user is updated first, so a
 * URL without ?v= already follows the new choice.
 */
export function ViewSwitch({ className }: { className?: string; current?: unknown }) {
  const navigate = useNavigate()
  const qc = useQueryClient()
  const view = useSeriesView()
  const setPreference = (preferredView: string) =>
    qc.setQueryData<Me | null>(['me'], (me) => (me ? { ...me, preferredView } : me))
  const save = $api.useMutation('put', '/api/auth/me/preferences', {
    onError: () => void qc.invalidateQueries({ queryKey: ['me'] }),
  })

  const choose = (next: SeriesView) => {
    if (next === view) return
    const preferredView = preferenceFromView(next)
    // The pill paints and starts sliding first, on the compositor; only then does the new view's render take the main thread.
    requestAnimationFrame(() =>
      setTimeout(() => {
        setPreference(preferredView)
        void navigate({
          to: '/',
          search: (prev: Record<string, unknown>) => ({ ...prev, v: next === 'kanban' ? 'kanban' : undefined, p: undefined }) as never,
          replace: true,
        })
        save.mutate({ body: { preferredView } })
      }),
    )
  }

  return <SegmentedControl label="Zobrazení" size="sm" options={options} value={view} onValueChange={choose} className={className} />
}
