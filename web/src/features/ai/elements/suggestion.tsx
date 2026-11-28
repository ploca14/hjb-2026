import type { ReactNode } from 'react'
import { Button as UiButton } from '@ui-sdk/react/button'

// AI Elements "Suggestion": ready-made prompts the person can send with one click.
export function Suggestions({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap justify-center gap-2">{children}</div>
}

export function Suggestion({ suggestion, onPick }: { suggestion: string; onPick: (suggestion: string) => void }) {
  return (
    <UiButton
      type="button"
      onClick={() => onPick(suggestion)}
      className="h-8 cursor-pointer rounded-full border border-line bg-surface px-3 text-small text-ink outline-none transition-colors duration-150 hover:bg-subtle focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-ink motion-reduce:transition-none"
    >
      {suggestion}
    </UiButton>
  )
}
