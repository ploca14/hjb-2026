import type { ReactNode } from 'react'

export type Tone = 'neutral' | 'info' | 'ok' | 'warn' | 'muted'

const tones: Record<Tone, string> = {
  neutral: 'bg-canvas text-ink border-line',
  info: 'bg-action/10 text-action-dark border-action/30',
  ok: 'bg-ok-bg text-ok border-ok/30',
  warn: 'bg-warn-bg text-warn border-warn/40',
  muted: 'bg-white text-muted border-line',
}

export function Badge({ tone = 'neutral', children, title }: { tone?: Tone; children: ReactNode; title?: string }) {
  return (
    <span title={title} className={`inline-flex items-center whitespace-nowrap rounded border px-1.5 py-0.5 text-xs font-bold ${tones[tone]}`}>
      {children}
    </span>
  )
}
