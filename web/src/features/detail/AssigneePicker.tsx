import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxItemIndicator,
  ComboboxList,
  ComboboxTrigger,
} from '@ui-sdk/react/combobox'
import { Check, Search } from 'lucide-react'
import { useRef, useState } from 'react'
import { cn } from '../../lib/cn'
import { menuContent, menuItem, NONE } from './shared'

type Option = { value: string; label: string }

/**
 * „Změnit“ next to who does the step: a text button that opens the people of the step's role with a search field on
 * top. It opens on the current assignee, scrolled into view, so a long list starts where the choice is.
 */
export function AssigneePicker({
  label,
  trigger,
  options,
  value,
  disabled,
  onChange,
}: {
  label: string
  trigger: string
  options: Option[]
  value: string
  disabled?: boolean
  onChange: (value: string) => void
}) {
  const [button, setButton] = useState<HTMLButtonElement | null>(null)
  const [query, setQuery] = useState('')
  const list = useRef<HTMLDivElement>(null)

  return (
    <Combobox<string>
      value={value}
      onValueChange={(v) => v != null && onChange(v)}
      itemToLabel={(v) => options.find((o) => o.value === v)?.label ?? v}
      query={query}
      onQueryChange={setQuery}
      onOpenChange={(open) => {
        if (!open) return
        setQuery('')
        // After the popup lays out: centre the current person in the list (only the list scrolls, never the page).
        requestAnimationFrame(() => {
          const box = list.current
          const item = box?.querySelector<HTMLElement>('[role="option"][data-selected]')
          if (!box || !item) return
          const offset = item.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop
          box.scrollTop = offset - (box.clientHeight - item.offsetHeight) / 2
        })
      }}
      onOpenChangeComplete={(open) => !open && button?.focus()}
      autoHighlight="always"
      disabled={disabled}
    >
      <ComboboxTrigger
        ref={setButton}
        aria-label={label}
        className="cursor-pointer rounded-xs border-0 bg-transparent p-0 font-medium text-ink underline decoration-1 underline-offset-3 outline-none hover:decoration-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink disabled:cursor-default disabled:text-muted"
      >
        {trigger}
      </ComboboxTrigger>
      <ComboboxContent anchor={button} sideOffset={6} align="start" className={cn(menuContent, 'flex w-64 flex-col p-0')}>
        <div className="flex items-center gap-2 border-b border-line px-3">
          <Search aria-hidden size={16} className="shrink-0 text-muted" />
          <ComboboxInput
            autoFocus
            aria-label="Hledat řešitele"
            placeholder="Hledat jméno"
            className="h-10 min-w-0 flex-1 border-0 bg-transparent p-0 text-body text-ink outline-none placeholder:text-muted"
          />
        </div>
        <ComboboxEmpty className="px-3 py-2 text-small text-muted empty:hidden">Nikdo takový.</ComboboxEmpty>
        <div ref={list} className="max-h-72 overflow-y-auto p-1 [scrollbar-width:thin]">
          <ComboboxList>
            {options.map((o) => (
              <ComboboxItem key={o.value} value={o.value} label={o.label} className={cn(menuItem, 'data-selected:font-medium')}>
                <ComboboxItemIndicator keepMounted className="inline-flex size-4 shrink-0 items-center justify-center not-data-selected:invisible">
                  <Check aria-hidden size={14} />
                </ComboboxItemIndicator>
                <span className={cn('truncate', o.value === NONE && 'text-muted')}>{o.label}</span>
              </ComboboxItem>
            ))}
          </ComboboxList>
        </div>
      </ComboboxContent>
    </Combobox>
  )
}
