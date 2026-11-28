import { useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { LayoutDashboard, SquareKanban, Table2 } from 'lucide-react'
import { useState } from 'react'
import { $api } from '../../app/api'
import type { Me } from '../../app/auth'
import { EXPLICIT, VIEWS, type ViewValue } from '../../features/series/views'
import { SegmentedControl } from '../ui/SegmentedControl'

const icons = { kanban: SquareKanban, overview: LayoutDashboard, classic: Table2 } as const

const options = VIEWS.map((v) => ({ value: v.value, label: v.label, icon: icons[v.value] }))

/** Kanban / Přehled / Klasická tabulka; the choice is saved per user (PUT /api/auth/me/preferences). */
export function ViewSwitch({ current }: { current: ViewValue }) {
  const navigate = useNavigate()
  const qc = useQueryClient()
  const [value, setValue] = useState(current)
  const [prev, setPrev] = useState(current)
  if (current !== prev) {
    setPrev(current)
    setValue(current)
  }
  const save = $api.useMutation('put', '/api/auth/me/preferences', {
    onSuccess: (_, { body }) =>
      qc.setQueryData<Me | null>(['me'], (me) => (me ? { ...me, preferredView: body.preferredView } : me)),
  })

  return (
    <SegmentedControl
      label="Zobrazení"
      iconOnlyOnMobile
      options={options}
      value={value}
      onValueChange={(next) => {
        setValue(next)
        const path = VIEWS.find((v) => v.value === next)!.path
        void navigate({ to: path, search: true, state: EXPLICIT })
        save.mutate({ body: { preferredView: next } })
      }}
    />
  )
}
