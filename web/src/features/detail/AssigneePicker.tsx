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
import { Check, ChevronDown, Search } from 'lucide-react'
import { useRef, useState } from 'react'
import { cn } from '../../lib/cn'
import { menuContent, menuItem, NONE } from './shared'

type Option = { value: string; label: string }

/**
 * Řešitel as a select: the trigger shows who does the step (or „Nepřiřazeno“ in muted text) with a chevron, at the
 * height, border and radius of the other form controls. It opens the people of the step's role with a search field on
 * top, centred on the current assignee, so a long list starts where the choice is.
 */
export function AssigneePicker({
  label,
  options,
  value,
  disabled,
  onChange,
  'data-agent-confirm': agentConfirm,
}: {
  label: string
  options: Option[]
  value: string
  disabled?: boolean
  onChange: (value: string) => void
  /** UI SDK mark on the trigger: picking a person saves at once, so the AI assistant asks first. */
  'data-agent-confirm'?: string
}) {
  const [button, setButton] = useState<HTMLButtonElement | null>(null)
  const [query, setQuery] = useState('')
  const list = useRef<HTMLDivElement>(null)
  const current = options.find((o) => o.value === value)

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
        aria-label={`${label}: ${current?.label ?? 'Nepřiřazeno'}`}
        data-agent-confirm={agentConfirm}
        className={cn(
          'group inline-flex h-10 w-64 max-w-full min-w-0 cursor-pointer items-center justify-between gap-2 rounded-md border border-line-strong bg-surface pr-2 pl-3 text-body text-ink',
          'transition-[scale,border-color,box-shadow] duration-150 ease-out outline-none hover:border-muted active:scale-[0.97] motion-reduce:transition-none motion-reduce:active:scale-100',
          'focus-visible:border-ink focus-visible:ring-1 focus-visible:ring-ink data-open:border-ink',
          'disabled:cursor-not-allowed disabled:opacity-45 disabled:active:scale-100',
        )}
      >
        <span className={cn('min-w-0 truncate', value === NONE && 'text-muted')}>{current?.label ?? 'Nepřiřazeno'}</span>
        <ChevronDown
          aria-hidden
          size={16}
          className="shrink-0 text-muted transition-[rotate] duration-200 ease-out group-data-open:rotate-180 motion-reduce:transition-none"
        />
      </ComboboxTrigger>
      <ComboboxContent anchor={button} sideOffset={6} align="start" className={cn(menuContent, 'flex w-(--anchor-width) min-w-64 flex-col p-0')}>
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
