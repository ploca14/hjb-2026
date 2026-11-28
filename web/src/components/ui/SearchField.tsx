import { Input, InputClear, InputGroup } from '@ui-sdk/react/input'
import { Search, X } from 'lucide-react'
import { cn } from '../../lib/cn'

export type SearchFieldProps = {
  value?: string
  defaultValue?: string
  onValueChange?: (value: string) => void
  /** Accessible name. */
  label?: string
  placeholder?: string
  className?: string
}

export function SearchField({ value, defaultValue, onValueChange, label = 'Hledat', placeholder, className }: SearchFieldProps) {
  return (
    <InputGroup
      className={cn(
        'flex h-9 min-w-0 cursor-text items-center rounded-md border border-line-strong bg-surface text-ink',
        'transition-[border-color,box-shadow] duration-150 ease-out hover:border-muted',
        'has-[input:focus-visible]:border-ink has-[input:focus-visible]:ring-1 has-[input:focus-visible]:ring-ink',
        'data-disabled:cursor-not-allowed data-disabled:opacity-45',
        className,
      )}
    >
      <Search aria-hidden size={16} className="ml-3 shrink-0 text-muted" />
      <Input
        type="search"
        aria-label={label}
        aria-keyshortcuts="/"
        placeholder={placeholder}
        value={value}
        defaultValue={defaultValue}
        onValueChange={onValueChange ? (v) => onValueChange(v) : undefined}
        className="h-full min-w-0 flex-1 bg-transparent px-2 text-body outline-none placeholder:text-muted [&::-webkit-search-cancel-button]:appearance-none"
      />
      {/* Fixed slot: the clear button only renders while there is text, and the field must not resize when it does. */}
      <span className="mr-1 grid size-7 shrink-0 place-items-center">
        <InputClear
          aria-label="Vymazat hledání"
          className={cn(
            'grid size-7 cursor-pointer place-items-center rounded-sm text-muted outline-none',
            'transition-[scale,opacity,color,background-color] duration-150 ease-out starting:scale-90 starting:opacity-0',
            'hover:bg-subtle hover:text-ink focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-ink active:scale-[0.97]',
            'motion-reduce:transition-[opacity,color,background-color] motion-reduce:starting:scale-100',
          )}
        >
          <X aria-hidden size={16} />
        </InputClear>
      </span>
    </InputGroup>
  )
}
