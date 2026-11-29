import { Popover, PopoverContent, PopoverDescription, PopoverTitle, PopoverTrigger } from '@ui-sdk/react/popover'
import { ListFilter, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Button, buttonClass } from '../../components/ui/Button'
import { Field, FieldLabel, TextInput } from '../../components/ui/Field'
import { cn } from '../../lib/cn'
import { useSetSeriesFilters } from '../series/useSeriesFilters'
import type { ColumnFilters } from './columnFilters'
import { useListFilters } from './columnFilters'
import type { SeriesColumn } from './columns'

/** Typing pauses this long before a column filter reaches the URL; the field itself is instant. */
const DEBOUNCE_MS = 250

/**
 * „Filtr sloupců“ next to „Sloupce“: one text field per column; a row stays when its column contains the text (case
 * and diacritics ignored). Over the loaded rows, client side. Active filters show as chips in the toolbar above.
 */
export function ColumnFilterMenu({ columns }: { columns: SeriesColumn[] }) {
  const { columnFilters } = useListFilters()
  const set = useSetSeriesFilters()
  const active = Object.keys(columnFilters).length
  const [draft, setDraft] = useState<ColumnFilters>(columnFilters)
  const [seen, setSeen] = useState(columnFilters)
  // Follow the URL when a chip's ✕ or „Zrušit filtry“ changes it elsewhere.
  if (seen !== columnFilters) {
    setSeen(columnFilters)
    setDraft(columnFilters)
  }
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])

  const change = (id: string, text: string) => {
    const next = { ...draft, [id]: text }
    if (!text) delete next[id]
    setDraft(next)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => set({ sl: next }), DEBOUNCE_MS)
  }
  const clearAll = () => {
    clearTimeout(timer.current)
    setDraft({})
    set({ sl: undefined })
  }

  return (
    <Popover>
      <PopoverTrigger className={cn(buttonClass({ variant: 'ghost', size: 'sm' }), active > 0 && 'font-semibold')}>
        <ListFilter aria-hidden size={16} className="shrink-0" />
        Filtr sloupců
        {active > 0 && (
          <span className="grid h-5 min-w-5 place-items-center rounded-full bg-ink px-1.5 text-caption font-semibold text-on-strong tabular-nums">
            {active}
            <span className="sr-only"> aktivní</span>
          </span>
        )}
      </PopoverTrigger>
      <PopoverContent
        sideOffset={4}
        align="end"
        className={cn(
          'z-50 m-0 w-[min(30rem,calc(100vw-2rem))] rounded-lg border border-line bg-surface p-4 text-ink shadow-pop outline-none',
          'origin-(--transform-origin) transition-[opacity,scale] duration-150 ease-out',
          'data-starting-style:scale-95 data-starting-style:opacity-0 data-ending-style:scale-95 data-ending-style:opacity-0 motion-reduce:transition-opacity',
        )}
      >
        <PopoverTitle className="m-0 text-h3 font-semibold">Filtr sloupců</PopoverTitle>
        <PopoverDescription className="m-0 mt-1 text-small text-muted">
          Zůstanou řádky, jejichž sloupec obsahuje zadaný text. Velikost písmen ani diakritika nehrají roli.
        </PopoverDescription>
        <div className="mt-4 grid grid-cols-2 gap-x-3 gap-y-3">
          {columns.map((c) => (
            <Field key={c.id}>
              <FieldLabel>{c.header}</FieldLabel>
              <TextInput
                autoComplete="off"
                className="h-8 text-small"
                placeholder="obsahuje…"
                value={draft[c.id] ?? ''}
                onValueChange={(v) => change(c.id, String(v))}
              />
            </Field>
          ))}
        </div>
        <div className="mt-4 flex justify-end">
          <Button variant="ghost" size="sm" icon={X} disabled={Object.keys(draft).length === 0} onClick={clearAll}>
            Zrušit filtry sloupců
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  )
}
