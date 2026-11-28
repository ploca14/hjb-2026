import type { ReactNode, Ref } from 'react'
import { ArrowUp } from 'lucide-react'
import { Textarea } from '@ui-sdk/react/textarea'
import { IconButton } from '../../../components/ui/Button'

// AI Elements "Prompt input" on UI SDK: a soft filled box, the text on top and the actions in a row below.
// Enter sends, Shift+Enter adds a line, the field grows with the text.
export function PromptInput({ onSubmit, children }: { onSubmit: () => void; children: ReactNode }) {
  return (
    <form
      className="shrink-0 px-4 pt-1 pb-4"
      onSubmit={(e) => {
        e.preventDefault()
        onSubmit()
      }}
    >
      <div className="flex flex-col rounded-2xl bg-subtle p-1.5 outline-1 outline-transparent transition-[outline-color] duration-150 focus-within:outline-line-strong motion-reduce:transition-none">
        {children}
      </div>
    </form>
  )
}

export function PromptInputTextarea({
  id,
  inputRef,
  value,
  onValueChange,
  onSubmit,
  placeholder,
  label,
}: {
  id?: string
  inputRef?: Ref<HTMLTextAreaElement>
  value: string
  onValueChange: (value: string) => void
  onSubmit: () => void
  placeholder: string
  label: string
}) {
  return (
    <Textarea
      id={id}
      ref={inputRef}
      autoResize
      submitShortcut="enter"
      value={value}
      onValueChange={(v) => onValueChange(v)}
      onSubmit={() => onSubmit()}
      placeholder={placeholder}
      aria-label={label}
      rows={1}
      className="max-h-40 min-h-10 resize-none border-0 bg-transparent px-2.5 pt-2 pb-1 leading-5 outline-none placeholder:text-muted"
    />
  )
}

export function PromptInputFooter({ children }: { children: ReactNode }) {
  return <div className="flex items-center justify-between gap-2 pl-2.5">{children}</div>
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
      className="ml-auto rounded-full"
    />
  )
}
