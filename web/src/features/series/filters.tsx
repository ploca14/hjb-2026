import { useRef, useState } from 'react'
import { Chip } from '../../ui/Chip'
import { inputClass } from '../../ui/inputs'
import { useLookups } from './queries'
import { FILTERS, useSeriesFilters } from './useSeriesFilters'

/** The Access toolbar: filter chips, machine, search. Shared by Přehled, Kanban and Klasická tabulka. */
export function FilterBar({ children }: { children?: React.ReactNode }) {
  const { filter, machineId, search, set } = useSeriesFilters()
  const { data: lookups } = useLookups()
  const [text, setText] = useState(search)
  const [prevSearch, setPrevSearch] = useState(search)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  if (search !== prevSearch) {
    setPrevSearch(search)
    setText(search)
  }

  return (
    <div className="mb-3 flex flex-wrap items-center gap-2">
      <div className="-mx-1 flex max-w-full gap-1.5 overflow-x-auto px-1 pb-1 md:flex-wrap md:overflow-visible md:pb-0">
        {FILTERS.map((f) => (
          <Chip key={f.value} active={filter === f.value} onClick={() => set({ f: f.value })}>
            {f.label}
          </Chip>
        ))}
      </div>
      <select aria-label="Přístroj" className={inputClass} value={machineId ?? ''} onChange={(e) => set({ m: e.target.value || undefined })}>
        <option value="">Přístroj: všechny</option>
        {lookups?.machines.map((m) => (
          <option key={m.id} value={m.id}>
            {m.name}
          </option>
        ))}
      </select>
      <input
        type="search"
        aria-label="Hledat"
        placeholder="Hledat RČ nebo jméno…"
        className={`${inputClass} w-full sm:w-56`}
        value={text}
        onChange={(e) => {
          const v = e.target.value
          setText(v)
          clearTimeout(timer.current)
          timer.current = setTimeout(() => set({ q: v }), 300)
        }}
      />
      {children}
    </div>
  )
}
