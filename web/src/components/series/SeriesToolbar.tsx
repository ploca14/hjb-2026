import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useLookups, type SeriesFilter } from '../../features/series/queries'
import { FILTERS, useSeriesFilters } from '../../features/series/useSeriesFilters'
import { FilterChips } from '../ui/FilterChips'
import { SearchField } from '../ui/SearchField'
import { Select } from '../ui/Select'

/** Local copy of a URL value: the control updates at once, and follows the URL when it changes elsewhere. */
function useMirror<T>(external: T) {
  const [local, setLocal] = useState(external)
  const [prev, setPrev] = useState(external)
  if (external !== prev) {
    setPrev(external)
    setLocal(external)
  }
  return [local, setLocal] as const
}

const ALL_MACHINES = 'all'

/** Filter chips, machine and search for Přehled, Kanban and Klasická tabulka. State lives in the URL (f, m, q). */
export function SeriesToolbar({ counts, children }: { counts?: Partial<Record<SeriesFilter, number>>; children?: ReactNode }) {
  const { filter, machineId, search, set } = useSeriesFilters()
  const { data: lookups } = useLookups()
  const [chip, setChip] = useMirror(filter)
  const [machine, setMachine] = useMirror(machineId ? String(machineId) : ALL_MACHINES)
  const [text, setText] = useMirror(search)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])

  const machines = [
    { value: ALL_MACHINES, label: 'Přístroj: všechny' },
    ...(lookups?.machines ?? []).map((m) => ({ value: String(m.id), label: m.name })),
  ]

  return (
    <div className="mb-3 flex flex-wrap items-center gap-2">
      <FilterChips
        label="Filtr sérií"
        options={FILTERS.map((f) => ({ ...f, count: counts?.[f.value] }))}
        value={chip}
        onValueChange={(v) => {
          setChip(v)
          set({ f: v })
        }}
        className="max-w-full md:flex-wrap"
      />
      <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
        <Select
          label="Přístroj"
          options={machines}
          value={machine}
          onValueChange={(v) => {
            const next = v ?? ALL_MACHINES
            setMachine(next)
            set({ m: next === ALL_MACHINES ? undefined : next })
          }}
          className="min-w-44"
        />
        <SearchField
          label="Hledat"
          placeholder="Hledat RČ nebo jméno…"
          value={text}
          onValueChange={(v) => {
            setText(v)
            clearTimeout(timer.current)
            timer.current = setTimeout(() => set({ q: v }), 300)
          }}
          className="w-full sm:w-64"
        />
      </div>
      {children ? <div className="ml-auto flex items-center gap-2">{children}</div> : null}
    </div>
  )
}
