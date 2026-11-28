import type { ReactNode } from 'react'
import { ArrowUp } from 'lucide-react'
import { Textarea } from '@ui-sdk/react/textarea'
import { IconButton } from '../../../components/ui/Button'

// AI Elements "Prompt input" on UI SDK: Enter sends, Shift+Enter adds a line, the field grows with the text.
export function PromptInput({ onSubmit, children }: { onSubmit: () => void; children: ReactNode }) {
  return (
    <form
      className="shrink-0 border-t border-line p-3"
      onSubmit={(e) => {
        e.preventDefault()
        onSubmit()
      }}
    >
      <div className="flex items-end gap-2 rounded-xl border border-line-strong bg-surface p-2 focus-within:outline-2 focus-within:outline-ink">
        {children}
      </div>
    </form>
  )
}

export function PromptInputTextarea({
  id,
  value,
  onValueChange,
  onSubmit,
  placeholder,
  label,
}: {
  id?: string
  value: string
  onValueChange: (value: string) => void
  onSubmit: () => void
  placeholder: string
  label: string
}) {
  return (
    <Textarea
      id={id}
      autoResize
      submitShortcut="enter"
      value={value}
      onValueChange={(v) => onValueChange(v)}
      onSubmit={() => onSubmit()}
      placeholder={placeholder}
      aria-label={label}
      rows={1}
      className="max-h-32 min-h-9 flex-1 resize-none border-0 bg-transparent px-2 py-1.5 outline-none"
    />
  )
}

export function PromptInputSubmit({ disabled }: { disabled: boolean }) {
  return (
    <IconButton
      type="submit"
      icon={ArrowUp}
      aria-label="Odeslat"
      variant="primary"
      size="sm"
      disabled={disabled}
      className="rounded-full"
    />
  )
}
