import { useQueries } from '@tanstack/react-query'
import { X } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { QUICK_FILTERS, useListFilters, useServerYear } from '../../features/classic/columnFilters'
import { SERIES_COLUMNS } from '../../features/classic/columns'
import { countQuery, useActiveSeriesTotal } from '../../features/overview/useSeriesCounts'
import { useLookups, type SeriesFilter } from '../../features/series/queries'
import { FILTERS, useSeriesFilters, type SeriesFilterPatch } from '../../features/series/useSeriesFilters'
import { cn } from '../../lib/cn'
import { Button, IconButton } from '../ui/Button'
import { FilterChips } from '../ui/FilterChips'
import { SearchField } from '../ui/SearchField'
import { Select } from '../ui/Select'
import { activeSeries } from '../../ui/format'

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

/** What each chip keeps (CONTRACTS § Series filters). Every filter except Archiv hides archived series. */
const FILTER_HINTS: Record<SeriesFilter, string> = {
  All: 'Všechny aktivní série, bez archivovaných.',
  Mine: 'Série, kde je vám přiřazený aktuální (otevřený) krok.',
  StartingWithin3Days: 'Zahájení ozařování dnes až za 3 dny.',
  ReadyForPlanning: 'Konturace je hotová, plánování ještě ne.',
  IncompleteRecords:
    'Neúplné záznamy pacientů: chybí datum zakreslení, nebo je zadané a plánování nemá přiřazeného fyzika, nebo série nemá žádný kurz.',
  ContouringOverdue: 'Konturace měla být hotová (datum zakreslení už minulo) a hotová není.',
  Archived: 'Archivované série. Ostatní filtry je nezobrazují.',
}

/**
 * Series count behind every chip for the current machine and search: one pageSize=1 request each (the API has no
 * per-filter totals). Under the 'series' key, so any series change refreshes them. The unfiltered active total is the
 * shared useActiveSeriesTotal (the page subtitle's query), not a second copy here.
 */
function useFilterCounts(machineId: number | undefined, search: string, enabled: boolean) {
  return useQueries({
    queries: FILTERS.map((f) => countQuery(f.value, machineId, search, enabled)),
    combine: (results) => {
      const counts: Partial<Record<SeriesFilter, number>> = {}
      FILTERS.forEach((f, i) => {
        const n = results[i].data
        if (n != null) counts[f.value] = n
      })
      return counts
    },
  })
}

/** How long typing pauses before the search reaches the URL (and the list and count requests). The field itself is instant. */
const SEARCH_DEBOUNCE_MS = 250

/** Defers a URL write by a frame, so the control paints its new state before the filtered list's render blocks the thread. */
const afterPaint = (fn: () => void) => requestAnimationFrame(() => setTimeout(fn))

export type SeriesToolbarProps = {
  /** Totals the page already knows (e.g. its list total for the active filter); they win over the fetched ones. */
  counts?: Partial<Record<SeriesFilter, number>>
  /** Fetch a count for every chip (one small request per filter). On by default. */
  fetchCounts?: boolean
  children?: ReactNode
  /** At the right end of the machine/search row, after the result count, right above the list (the view switch). */
  aside?: ReactNode
  /** Rows left after the client-side filters (column filters, quick counts); replaces the active chip's total in the result count. */
  shown?: number
}

/**
 * Přehled sérií toolbar (Figma Toolbar): the filter chips on their own row, then machine and search followed by what
 * is applied („Aktivní filtry: … ✕ · Zrušit vše“) and how many series match („Nalezeno 14 z 85“), right above the
 * list. Anything applied is outlined in black. State lives in the URL (f, m, q).
 */
export function SeriesToolbar({ counts, fetchCounts = true, children, aside, shown: shownRows }: SeriesToolbarProps) {
  const { filter, machineId, search, set } = useSeriesFilters()
  const { columnFilters, quick } = useListFilters()
  const year = useServerYear()
  const fetched = useFilterCounts(machineId, search, fetchCounts)
  const active = useActiveSeriesTotal()
  const shown = { ...fetched, ...counts }
  const { data: lookups } = useLookups()
  const [chip, setChip] = useMirror(filter)
  const [machine, setMachine] = useMirror(machineId ? String(machineId) : ALL_MACHINES)
  const [text, setText] = useMirror(search)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])

  const machines = [
    { value: ALL_MACHINES, label: 'Přístroj: všechny' },
    ...(lookups?.machines ?? []).map((m) => ({ value: String(m.id), label: `Přístroj: ${m.name}` })),
  ]
  const machineName = lookups?.machines.find((m) => m.id === machineId)?.name ?? (machineId ? `#${machineId}` : null)
  const filterLabel = FILTERS.find((f) => f.value === filter)?.label ?? filter
  const quickLabel = QUICK_FILTERS.find((f) => f.value === quick)?.label(year)

  const clear = (patch: SeriesFilterPatch) => {
    if ('q' in patch) {
      clearTimeout(timer.current)
      setText('')
    }
    if ('f' in patch) setChip('All')
    if ('m' in patch) setMachine(ALL_MACHINES)
    set(patch)
  }

  const tokens: Token[] = [
    filter !== 'All' && { key: 'f', label: filterLabel, remove: `Zrušit filtr ${filterLabel}`, patch: { f: undefined } },
    machineName && { key: 'm', label: machineName, prefix: 'Přístroj', remove: `Zrušit přístroj ${machineName}`, patch: { m: undefined } },
    search && { key: 'q', label: `„${search}“`, prefix: 'Hledání', remove: 'Zrušit hledání', patch: { q: undefined } },
    ...Object.entries(columnFilters).map(([id, text]): Token => {
      const header = SERIES_COLUMNS.find((c) => c.id === id)?.header ?? id
      const rest = { ...columnFilters }
      delete rest[id]
      return { key: `sl-${id}`, label: `„${text}“`, prefix: header, remove: `Zrušit filtr sloupce ${header}`, patch: { sl: rest } }
    }),
    quickLabel && { key: 'k', label: quickLabel, remove: `Zrušit filtr ${quickLabel}`, patch: { k: undefined } },
  ].filter((t) => !!t)

  const clientFiltered = Object.keys(columnFilters).length > 0 || !!quick
  const result = clientFiltered ? shownRows : shown[filter]

  return (
    <div className="mb-3 flex flex-col gap-3">
      <div className="flex min-w-0 items-center gap-2">
        <FilterChips
          label="Filtr sérií"
          options={FILTERS.map((f) => ({ ...f, count: shown[f.value], hint: FILTER_HINTS[f.value] }))}
          showCounts={fetchCounts || counts != null}
          wrap
          value={chip}
          onValueChange={(v) => {
            setChip(v)
            afterPaint(() => set({ f: v }))
          }}
          className="max-w-full"
        />
        {children ? <div className="ml-auto flex shrink-0 items-center gap-2">{children}</div> : null}
      </div>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-2">
        <Select
          label="Přístroj"
          options={machines}
          value={machine}
          onValueChange={(v) => {
            const next = v ?? ALL_MACHINES
            setMachine(next)
            afterPaint(() => set({ m: next === ALL_MACHINES ? undefined : next }))
          }}
          className={cn('w-44', machineId && 'border-ink font-medium')}
        />
        <SearchField
          label="Hledat"
          placeholder="Hledat RČ nebo jméno…"
          value={text}
          onValueChange={(v) => {
            setText(v)
            clearTimeout(timer.current)
            timer.current = setTimeout(() => set({ q: v }), SEARCH_DEBOUNCE_MS)
          }}
          className={cn('w-60 max-sm:w-full', search && 'border-ink')}
        />
        <div role="group" aria-label="Aktivní filtry" className="flex min-w-0 flex-wrap items-center gap-1.5 sm:ml-2">
          {tokens.length > 0 && <span className="text-small text-muted">Aktivní filtry:</span>}
          {tokens.map((t) => (
            <ActiveToken key={t.key} token={t} onRemove={() => clear(t.patch)} />
          ))}
          {/* Always here, so the quick action has one place; disabled while nothing is applied. */}
          <Button
            variant="ghost"
            size="sm"
            icon={X}
            disabled={tokens.length === 0}
            onClick={() => clear({ f: undefined, m: undefined, q: undefined, sl: undefined, k: undefined })}
            className={cn('h-7 gap-1 px-2', tokens.length > 0 && 'text-warn hover:bg-warn-bg hover:text-warn')}
          >
            Zrušit filtry
          </Button>
        </div>
        {/* Always rendered with ml-auto, so the view switch keeps the right edge while the count is still loading. */}
        <div className="ml-auto flex shrink-0 items-center gap-4">
          <ResultCount filter={filter} result={result} active={active} filtered={tokens.length > 0} />
          {aside}
        </div>
      </div>
    </div>
  )
}

type Token = { key: string; label: string; prefix?: string; remove: string; patch: SeriesFilterPatch }

function ActiveToken({ token, onRemove }: { token: Token; onRemove: () => void }) {
  return (
    <span className="inline-flex h-7 max-w-full min-w-0 items-center gap-0.5 rounded-full border border-ink bg-surface pr-0.5 pl-2.5 text-small font-medium text-ink">
      <span className="truncate">
        {token.prefix ? <span className="font-normal text-muted">{token.prefix}: </span> : null}
        {token.label}
      </span>
      <IconButton
        icon={X}
        size="sm"
        aria-label={token.remove}
        onClick={onRemove}
        className="size-6 rounded-full text-muted hover:text-ink"
      />
    </span>
  )
}

function ResultCount({ filter, result, active, filtered }: { filter: SeriesFilter; result?: number; active?: number; filtered: boolean }) {
  if (result == null) return null
  let text: string
  if (filter === 'Archived') text = `Nalezeno ${result} v archivu`
  else if (!filtered || active == null) text = activeSeries(result)
  else text = `Nalezeno ${result} z ${active}`
  return (
    <p role="status" className="m-0 text-small font-medium whitespace-nowrap text-ink tabular-nums">
      {text}
    </p>
  )
}
