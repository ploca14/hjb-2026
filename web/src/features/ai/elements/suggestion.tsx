import type { ReactNode } from 'react'
import { Button } from '../../../components/ui/Button'

// AI Elements "Suggestion": ready-made prompts the person can send with one click.
export function Suggestions({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap gap-2">{children}</div>
}

export function Suggestion({ suggestion, onPick }: { suggestion: string; onPick: (suggestion: string) => void }) {
  return (
    <Button variant="secondary" size="sm" className="rounded-full" onClick={() => onPick(suggestion)}>
      {suggestion}
    </Button>
  )
}
