import { useAsyncOptions } from '@ui-sdk/react/async-options'
import {
  Combobox,
  ComboboxClear,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxItemIndicator,
  ComboboxList,
  ComboboxStatus,
} from '@ui-sdk/react/combobox'
import { Check, Search, X } from 'lucide-react'
import { useRef } from 'react'
import { api } from '../../app/api'
import { cn } from '../../lib/cn'
import { birthNumberDigits, formatBirthNumber } from './birthNumber'
import { patientLabel, seriesCount, type Patient } from './format'

type PatientOption = { value: string; label: string; patient: Patient }

const SEARCH_REASONS = new Set<string>(['input-change', 'clear-press', 'imperative', 'reset'])

async function searchPatients(query: string, { signal }: { signal: AbortSignal }): Promise<PatientOption[]> {
  const term = query.trim()
  if (term.length < 2) return []
  const search = /^[\d\s/]+$/.test(term) ? birthNumberDigits(term) : term
  const { data, response } = await api.GET('/api/patients', { params: { query: { search } }, signal })
  if (!response.ok || !data) throw new Error(`Patient search failed (${response.status})`)
  return data.slice(0, 50).map((p) => ({ value: String(p.id), label: patientLabel(p), patient: p }))
}

export function PatientPicker({
  selected,
  onSelect,
  onBlur,
}: {
  selected: Patient | null
  onSelect: (patient: Patient | null) => void
  onBlur?: () => void
}) {
  const results = useAsyncOptions(searchPatients, { debounce: 250 })
  // „Left the field“ for validation means: searched or picked something, then focus moved away with the list closed.
  // Focus passing through an untouched picker, or leaving while the results are still open, isn't a blur yet.
  const touched = useRef(false)
  const focused = useRef(false)
  const open = useRef(false)
  const left = () => {
    if (touched.current && !focused.current && !open.current) onBlur?.()
  }

  return (
    <Combobox<string>
      items={results.items}
      filter={false}
      status={results.status}
      value={selected ? String(selected.id) : null}
      itemToLabel={(v) => (selected && String(selected.id) === v ? patientLabel(selected) : v)}
      onQueryChange={(q, details) => {
        // The search follows the input's text, whoever wrote it: typing, the clear button, a form reset, or a
        // controller / agent bridge setting it („imperative“). Only the chosen patient's label (item-press) and the
        // text the input restores when it closes aren't searches.
        if (!SEARCH_REASONS.has(details.reason)) return
        touched.current = true
        results.setQuery(q)
      }}
      onOpenChange={(next) => {
        open.current = next
        if (!next) left()
      }}
      onValueChange={(v) => {
        touched.current = true
        if (v == null) return onSelect(null)
        const hit = results.items.find((o) => o.value === v)
        if (hit) onSelect(hit.patient)
      }}
      autoHighlight
    >
      <div className="relative">
        <Search aria-hidden size={16} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted" />
        <ComboboxInput
          placeholder="Příjmení, jméno nebo rodné číslo"
          onFocus={() => {
            focused.current = true
          }}
          onBlur={() => {
            focused.current = false
            left()
          }}
          className={cn(
            'h-10 w-full min-w-0 rounded-md border border-line-strong bg-surface pr-10 pl-9 text-body text-ink outline-none placeholder:text-muted',
            'transition-[border-color,box-shadow] duration-150 ease-out hover:border-muted',
            'focus-visible:border-ink focus-visible:ring-1 focus-visible:ring-ink aria-invalid:border-warn aria-invalid:focus-visible:ring-warn',
          )}
        />
        <ComboboxClear
          aria-label="Zrušit výběr pacienta"
          className="absolute top-1/2 right-1.5 grid size-7 -translate-y-1/2 cursor-pointer place-items-center rounded-sm text-muted outline-none hover:bg-subtle hover:text-ink focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-ink"
        >
          <X aria-hidden size={16} />
        </ComboboxClear>
      </div>
      <ComboboxContent
        sideOffset={4}
        align="start"
        className={cn(
          'm-0 max-h-[min(360px,var(--available-height))] w-(--anchor-width) overflow-y-auto rounded-md border border-line bg-surface p-1 text-ink shadow-pop',
          'origin-(--transform-origin) transition-[opacity,scale] duration-150 ease-out',
          'data-starting-style:scale-95 data-starting-style:opacity-0 data-ending-style:scale-95 data-ending-style:opacity-0 data-ending-style:duration-100',
          'motion-reduce:transition-opacity',
        )}
      >
        <ComboboxStatus className="px-2.5 py-1.5 text-caption text-muted empty:hidden">
          {(state) =>
            state.status === 'error'
              ? 'Pacienty se nepodařilo načíst.'
              : state.loading
                ? 'Hledám…'
                : results.query.trim().length < 2
                  ? 'Napište aspoň 2 znaky.'
                  : null
          }
        </ComboboxStatus>
        <ComboboxEmpty className="px-2.5 py-1.5 text-small text-muted empty:hidden">
          {(state) =>
            state.empty && !state.loading && state.query.trim().length >= 2
              ? `Žádný pacient neodpovídá „${state.query.trim()}“. Založte nového.`
              : null
          }
        </ComboboxEmpty>
        <ComboboxList>
          {(state) =>
            (state.items as PatientOption[]).map((o) => (
              <ComboboxItem
                key={o.value}
                value={o.value}
                label={o.label}
                className="flex cursor-pointer items-center gap-3 rounded-sm px-2.5 py-1.5 outline-none data-highlighted:bg-subtle data-selected:font-medium"
              >
                <span className="flex min-w-0 flex-col">
                  <span className="truncate text-body text-ink">
                    {o.patient.lastName} {o.patient.firstName}
                  </span>
                  <span className="text-caption text-muted tabular-nums">
                    {formatBirthNumber(o.patient.birthNumber)} · {seriesCount(o.patient.seriesCount)}
                  </span>
                </span>
                <ComboboxItemIndicator className="ml-auto inline-flex">
                  <Check aria-hidden size={16} />
                </ComboboxItemIndicator>
              </ComboboxItem>
            ))
          }
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  )
}

