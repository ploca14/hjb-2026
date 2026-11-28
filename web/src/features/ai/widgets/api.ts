/**
 * The widget builder's own endpoints (/api/ai/widgets, /api/ai/dashboard). They are not in the generated client
 * (AI endpoints stay out of the core contract), so these are small typed fetches. AI code may only write to /api/ai/*.
 */

export type WidgetColumn = {
  name: string
  type: 'text' | 'number' | 'date' | 'bool'
}
export type DryRun = {
  ok: boolean
  error: string | null
  columns: WidgetColumn[]
  rowCount: number
  sampleRows: Record<string, unknown>[]
  truncated: boolean
}
export type Preview = {
  ok: boolean
  error: string | null
  html: string | null
  rowCount: number
}
export type WidgetDto = {
  id: number
  title: string
  explanation: string
  prompt: string
  updatedAt: string
}
export type SaveWidget = {
  title: string
  explanation: string
  prompt: string
  sql: string
  template: string
}
export type Rendered = { html: string | null; error: string | null }

export type BuiltinWidgetDto = {
  key: string
  title: string
  explanation: string
}

/** One card's place in the grid (react-grid-layout item). `i` is the card id: `builtin:<key>` or `widget:<id>`. */
export type LayoutItem = {
  i: string
  x: number
  y: number
  w: number
  h: number
}
export type Breakpoint = 'lg' | 'md' | 'sm'
/** The cards on the dashboard, in order, and where each sits per breakpoint (missing breakpoints are derived). */
export type SavedLayout = {
  version?: number
  cards: string[]
  layouts: Partial<Record<Breakpoint, LayoutItem[]>>
}

const json = { 'Content-Type': 'application/json' }

async function read<T>(res: Response): Promise<T> {
  if (!res.ok) {
    let detail = res.statusText
    try {
      const body = await res.json()
      detail = body.detail ?? body.title ?? detail
    } catch {
      /* not JSON */
    }
    throw new Error(detail || `HTTP ${res.status}`)
  }
  return res.status === 204 ? (undefined as T) : ((await res.json()) as T)
}

export const widgetApi = {
  schema: async () => (await read<{ schema: string }>(await fetch('/api/ai/widgets/schema'))).schema,
  dryRun: async (sql: string, signal?: AbortSignal) =>
    read<DryRun>(
      await fetch('/api/ai/widgets/dry-run', {
        method: 'POST',
        headers: json,
        body: JSON.stringify({ sql }),
        signal,
      }),
    ),
  preview: async (sql: string, template: string, signal?: AbortSignal) =>
    read<Preview>(
      await fetch('/api/ai/widgets/preview', {
        method: 'POST',
        headers: json,
        body: JSON.stringify({ sql, template }),
        signal,
      }),
    ),
  list: async () => read<WidgetDto[]>(await fetch('/api/ai/widgets')),
  create: async (w: SaveWidget) =>
    read<WidgetDto>(
      await fetch('/api/ai/widgets', {
        method: 'POST',
        headers: json,
        body: JSON.stringify(w),
      }),
    ),
  update: async (id: number, w: SaveWidget) =>
    read<WidgetDto>(
      await fetch(`/api/ai/widgets/${id}`, {
        method: 'PUT',
        headers: json,
        body: JSON.stringify(w),
      }),
    ),
  remove: async (id: number) => read<void>(await fetch(`/api/ai/widgets/${id}`, { method: 'DELETE' })),
  render: async (id: number) => read<Rendered>(await fetch(`/api/ai/widgets/${id}/render`)),
  builtins: async () => read<BuiltinWidgetDto[]>(await fetch('/api/ai/widgets/builtin')),
  renderBuiltin: async (key: string) => read<Rendered>(await fetch(`/api/ai/widgets/builtin/${encodeURIComponent(key)}/render`)),
  layout: async () => (await read<{ layout: SavedLayout | null }>(await fetch('/api/ai/dashboard/layout'))).layout,
  saveLayout: async (layout: SavedLayout) =>
    read<void>(
      await fetch('/api/ai/dashboard/layout', {
        method: 'PUT',
        headers: json,
        body: JSON.stringify({ layout }),
      }),
    ),
}

export const widgetQueryKey = (cardId: string) => ['ai-widget', cardId] as const
