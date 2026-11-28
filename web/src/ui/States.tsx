import { errorText } from './errors'

export function Loading({ label = 'Načítám…' }: { label?: string }) {
  return (
    <div className="flex items-center gap-2 p-4 text-sm text-muted" role="status">
      <span className="h-4 w-4 animate-spin rounded-full border-2 border-line border-t-action" aria-hidden />
      {label}
    </div>
  )
}

export function ErrorBox({ error }: { error: unknown }) {
  return (
    <div className="rounded-md border border-warn/40 bg-warn-bg px-3 py-2 text-sm text-warn" role="alert">
      {errorText(error)}
    </div>
  )
}

export function Empty({ children }: { children: React.ReactNode }) {
  return <div className="p-6 text-center text-sm text-muted">{children}</div>
}

