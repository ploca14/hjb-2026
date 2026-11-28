import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useLocation, useNavigate } from 'react-router'
import { api, unwrap } from '../../app/api'
import type { Me } from '../../app/auth'
import { EXPLICIT, VIEWS, type ViewValue } from './views'

/** Kanban / Přehled / Klasická tabulka; the choice is saved per user (PUT /api/auth/me/preferences). */
export function ViewSwitch({ current }: { current: ViewValue }) {
  const navigate = useNavigate()
  const { search } = useLocation()
  const qc = useQueryClient()
  const save = useMutation({
    mutationFn: (preferredView: string) => unwrap(api.PUT('/api/auth/me/preferences', { body: { preferredView } })),
    onSuccess: (_, preferredView) => qc.setQueryData<Me | null>(['me'], (me) => (me ? { ...me, preferredView } : me)),
  })

  return (
    <div role="tablist" aria-label="Zobrazení" className="inline-flex rounded-md border border-line bg-white p-0.5">
      {VIEWS.map((v) => (
        <button
          key={v.value}
          role="tab"
          aria-selected={current === v.value}
          className={`rounded px-3 py-1.5 text-sm ${current === v.value ? 'bg-action font-bold text-white' : 'text-ink hover:bg-canvas'}`}
          onClick={() => {
            if (v.value !== current) navigate(v.path + search, { state: EXPLICIT })
            save.mutate(v.value)
          }}
        >
          {v.label}
        </button>
      ))}
    </div>
  )
}
