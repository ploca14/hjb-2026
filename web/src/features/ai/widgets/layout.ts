import type { Breakpoint, LayoutItem, SavedLayout } from './api'

export const BREAKPOINTS: Record<Breakpoint, number> = {
  lg: 760,
  md: 480,
  sm: 0,
}
/**
 * The page grid. On a desktop the dashboard is 12 columns wide; a row is 80 px. A card's size is whole grid cells
 * (w columns × h rows), e.g. 6 × 4 = half the page, 4 rows high. Narrow screens use 6 columns, phones one.
 */
export const COLS: Record<Breakpoint, number> = { lg: 12, md: 6, sm: 1 }
export const ROW_HEIGHT = 80
export const GAP = 16
/** Smallest and largest card, in grid cells. */
export const MIN_SIZE = { w: 3, h: 2 }
export const MAX_H = 10
export const NEW_CARD = { w: 6, h: 4 }
/** Saved layouts with another version (another row height) are replaced by the default. */
export const LAYOUT_VERSION = 2

export const colsFor = (width: number): number => (width >= BREAKPOINTS.lg ? COLS.lg : width >= BREAKPOINTS.md ? COLS.md : COLS.sm)

/** Card widths in the menu: a third, half and the whole row of the 12-column grid. */
export const SIZES = [
  { label: '4 sloupce (třetina)', w: 4 },
  { label: '6 sloupců (polovina)', w: 6 },
  { label: '12 sloupců (celá šířka)', w: 12 },
] as const

export const builtinId = (key: string) => `builtin:${key}`
export const widgetId = (id: number) => `widget:${id}`

export function parseCardId(id: string): { kind: 'builtin'; key: string } | { kind: 'widget'; id: number } | null {
  if (id.startsWith('builtin:')) return { kind: 'builtin', key: id.slice(8) }
  const n = Number(id.slice(7))
  return id.startsWith('widget:') && Number.isInteger(n) ? { kind: 'widget', id: n } : null
}

const DEFAULT_LG: LayoutItem[] = [
  { i: builtinId('my-work'), x: 0, y: 0, w: 6, h: 5 },
  { i: builtinId('waiting'), x: 6, y: 0, w: 6, h: 5 },
  { i: builtinId('week'), x: 0, y: 5, w: 6, h: 5 },
  { i: builtinId('late-by-step'), x: 6, y: 5, w: 6, h: 3 },
]

export const defaultLayout = (): SavedLayout => ({
  version: LAYOUT_VERSION,
  cards: DEFAULT_LG.map((l) => l.i),
  layouts: { lg: DEFAULT_LG },
})

/**
 * The saved layout, or the default; drops cards whose widget no longer exists. A layout from an older grid is replaced
 * by the default, but the user's own widgets from it stay, added under the default cards.
 */
export function normalize(saved: SavedLayout | null | undefined, exists: (id: string) => boolean): SavedLayout {
  const valid = !!saved && Array.isArray(saved.cards) && !!saved.layouts
  let base = valid && saved.version === LAYOUT_VERSION ? saved : defaultLayout()
  if (valid && base !== saved) for (const id of saved.cards) if (id.startsWith('widget:')) base = withCard(base, id)
  const cards = base.cards.filter(exists)
  const layouts: SavedLayout['layouts'] = {}
  for (const [bp, items] of Object.entries(base.layouts) as [Breakpoint, LayoutItem[]][]) {
    layouts[bp] = items.filter((l) => cards.includes(l.i))
  }
  return { version: LAYOUT_VERSION, cards, layouts }
}

export const bottom = (items: LayoutItem[]) => items.reduce((y, l) => Math.max(y, l.y + l.h), 0)

/** A new card goes to the bottom, half wide. Smaller breakpoints are dropped so the grid derives them again. */
export function withCard(layout: SavedLayout, id: string, size: { w: number; h: number } = NEW_CARD): SavedLayout {
  if (layout.cards.includes(id)) return layout
  const lg = layout.layouts.lg ?? []
  return {
    version: LAYOUT_VERSION,
    cards: [...layout.cards, id],
    layouts: { lg: [...lg, { i: id, x: 0, y: bottom(lg), ...size }] },
  }
}

export function withoutCard(layout: SavedLayout, id: string): SavedLayout {
  const layouts: SavedLayout['layouts'] = {}
  for (const [bp, items] of Object.entries(layout.layouts) as [Breakpoint, LayoutItem[]][]) {
    layouts[bp] = items.filter((l) => l.i !== id)
  }
  return { ...layout, cards: layout.cards.filter((c) => c !== id), layouts }
}

/** Width from the card menu (lg grid); keeps the card inside the row. */
export function withWidth(layout: SavedLayout, id: string, w: number): SavedLayout {
  const lg = (layout.layouts.lg ?? []).map((l) => (l.i === id ? { ...l, w, x: Math.min(l.x, COLS.lg - w) } : l))
  return { ...layout, layouts: { lg } }
}

/** Move a card one place up or down in reading order (keyboard alternative to dragging). */
export function moved(layout: SavedLayout, id: string, dir: -1 | 1): SavedLayout {
  const lg = [...(layout.layouts.lg ?? [])].sort((a, b) => a.y - b.y || a.x - b.x)
  const i = lg.findIndex((l) => l.i === id)
  const j = i + dir
  if (i < 0 || j < 0 || j >= lg.length) return layout
  const a = lg[i]
  const b = lg[j]
  const swapped = lg.map((l) => (l.i === a.i ? { ...l, x: b.x, y: b.y } : l.i === b.i ? { ...l, x: a.x, y: a.y } : l))
  return { ...layout, layouts: { lg: swapped } }
}
