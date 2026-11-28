import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Responsive, useContainerWidth, type Layout, type ResponsiveLayouts } from 'react-grid-layout'
import 'react-grid-layout/css/styles.css'
import './widgets.css'
import { Check, LayoutGrid, Plus } from 'lucide-react'
import { PageHeader } from '../../../components/shell/PageHeader'
import { Button } from '../../../components/ui/Button'
import { ErrorNotice } from '../../admin/pageKit'
import { AddWidgetDialog, type Available } from './AddWidgetDialog'
import { widgetApi, widgetQueryKey, type Breakpoint, type LayoutItem, type SavedLayout, type WidgetDto } from './api'
import {
  BREAKPOINTS,
  bottom,
  builtinId,
  COLS,
  colsFor,
  GAP,
  MAX_H,
  MIN_SIZE,
  moved,
  normalize,
  parseCardId,
  ROW_HEIGHT,
  widgetId,
  withCard,
  withoutCard,
  withWidth,
} from './layout'
import { loadWidgetRuntime } from './runtime'
import { cn } from '../../../lib/cn'
import { WidgetCard } from './WidgetCard'

type CardInfo = { title: string; explanation: string; widget?: WidgetDto }

/** Side padding of the grid. The cells drawn in edit mode use the same numbers as react-grid-layout. */
const PAD_X = 8

/**
 * „Moje nástěnka“: prepared views and the user's own Gemini widgets on a 12-column grid. Cards move and resize only in
 * edit mode („Upravit rozložení“), which shows the grid cells; „Hotovo“ saves, „Zrušit“ returns the previous layout.
 * The layout is saved per user on the backend, so it follows them to another computer.
 */
export function DashboardPage() {
  useEffect(loadWidgetRuntime, [])
  const qc = useQueryClient()
  const builtins = useQuery({
    queryKey: ['ai-widgets', 'builtin'],
    queryFn: widgetApi.builtins,
    staleTime: Infinity,
  })
  const widgets = useQuery({
    queryKey: ['ai-widgets', 'mine'],
    queryFn: widgetApi.list,
  })
  const saved = useQuery({
    queryKey: ['ai-widgets', 'layout'],
    queryFn: widgetApi.layout,
    staleTime: Infinity,
  })

  const cards = useMemo(() => {
    const m = new Map<string, CardInfo>()
    for (const b of builtins.data ?? []) m.set(builtinId(b.key), { title: b.title, explanation: b.explanation })
    for (const w of widgets.data ?? [])
      m.set(widgetId(w.id), {
        title: w.title,
        explanation: w.explanation,
        widget: w,
      })
    return m
  }, [builtins.data, widgets.data])

  const ready = builtins.isSuccess && widgets.isSuccess && saved.isSuccess
  // Until the first change the layout comes from the server; after that the page holds it.
  const [edited, setEdited] = useState<SavedLayout | null>(null)
  const layout = edited ?? (ready ? normalize(saved.data, (id) => cards.has(id)) : null)

  // Edit mode keeps the layout from before it, for „Zrušit“. Changes made in it are saved once, on „Hotovo“.
  const [before, setBefore] = useState<SavedLayout | null>(null)
  const editMode = before !== null

  // Outside edit mode (adding or removing a card) save 600 ms after the last change.
  const timer = useRef<number | undefined>(undefined)
  const save = (next: SavedLayout) => {
    qc.setQueryData(['ai-widgets', 'layout'], next)
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => void widgetApi.saveLayout(next).catch(() => {}), 600)
  }
  const update = (next: SavedLayout) => {
    setEdited(next)
    if (!editMode) save(next)
  }
  useEffect(() => () => window.clearTimeout(timer.current), [])

  const startEdit = () => layout && setBefore(layout)
  const finishEdit = () => {
    if (layout) save(layout)
    setBefore(null)
  }
  const cancelEdit = () => {
    if (before) setEdited(before)
    setBefore(null)
  }

  const [dialog, setDialog] = useState<{
    open: boolean
    editing: WidgetDto | null
  }>({ open: false, editing: null })

  const error = builtins.error ?? widgets.error ?? saved.error
  const available: Available[] = layout
    ? [...cards.entries()]
        .filter(([id]) => !layout.cards.includes(id))
        .map(([cardId, c]) => ({
          cardId,
          title: c.title,
          explanation: c.explanation,
          widgetId: c.widget?.id,
        }))
    : []

  return (
    <>
      <PageHeader
        title="Moje nástěnka"
        subtitle={
          editMode
            ? `Mřížka ${COLS.lg} sloupců, řádek ${ROW_HEIGHT} px. Kartu přetáhněte, velikost změníte za pravý dolní roh.`
            : 'Přehledy, které si skládáte sami.'
        }
        actions={
          editMode ? (
            <>
              <Button variant="secondary" onClick={cancelEdit}>
                Zrušit
              </Button>
              <Button icon={Check} onClick={finishEdit}>
                Hotovo
              </Button>
            </>
          ) : (
            <>
              <Button variant="secondary" icon={LayoutGrid} onClick={startEdit} disabled={!layout || layout.cards.length === 0}>
                Upravit rozložení
              </Button>
              <Button icon={Plus} onClick={() => setDialog({ open: true, editing: null })} disabled={!layout}>
                Přidat widget
              </Button>
            </>
          )
        }
      />
      {error ? (
        <ErrorNotice error={error} />
      ) : !layout ? (
        <div role="status" aria-label="Načítám nástěnku" className="grid gap-4 md:grid-cols-2">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-72 animate-pulse rounded-lg bg-subtle motion-reduce:animate-none" />
          ))}
        </div>
      ) : layout.cards.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed border-line-strong px-6 py-16 text-center">
          <p className="m-0 text-body font-medium text-ink">Nástěnka je prázdná.</p>
          <Button icon={Plus} variant="secondary" onClick={() => setDialog({ open: true, editing: null })}>
            Přidat widget
          </Button>
        </div>
      ) : (
        <Grid layout={layout} cards={cards} editMode={editMode} onChange={update} onEdit={(w) => setDialog({ open: true, editing: w })} />
      )}

      <AddWidgetDialog
        open={dialog.open}
        editing={dialog.editing}
        onOpenChange={(open) => setDialog((d) => ({ ...d, open }))}
        available={available}
        onAddExisting={(id) => {
          if (layout) update(withCard(layout, id))
          setDialog({ open: false, editing: null })
        }}
        onSaved={(w, isNew) => {
          qc.setQueryData<WidgetDto[]>(['ai-widgets', 'mine'], (list = []) =>
            isNew ? [...list, w] : list.map((x) => (x.id === w.id ? w : x)),
          )
          void qc.invalidateQueries({
            queryKey: widgetQueryKey(widgetId(w.id)),
          })
          if (isNew && layout) update(withCard(layout, widgetId(w.id)))
        }}
        onDeleted={(id) => {
          qc.setQueryData<WidgetDto[]>(['ai-widgets', 'mine'], (list = []) => list.filter((x) => x.id !== id))
          if (layout) update(withoutCard(layout, widgetId(id)))
        }}
      />
    </>
  )
}

function Grid({
  layout,
  cards,
  editMode,
  onChange,
  onEdit,
}: {
  layout: SavedLayout
  cards: Map<string, CardInfo>
  editMode: boolean
  onChange: (next: SavedLayout) => void
  onEdit: (w: WidgetDto) => void
}) {
  const { width, containerRef, mounted } = useContainerWidth()
  const cols = colsFor(width)
  const bp: Breakpoint = cols === COLS.lg ? 'lg' : cols === COLS.md ? 'md' : 'sm'
  // While resizing, the size badge follows the pointer; the layout itself changes on release.
  const [live, setLive] = useState<{ i: string; w: number; h: number } | null>(null)
  // The card just dropped or resized gets one ripple, so it's clear where it landed. `n` restarts it on a second drop.
  const [dropped, setDropped] = useState<{ i: string; n: number } | null>(null)
  const land = (i: string | undefined) => i && setDropped((d) => ({ i, n: (d?.n ?? 0) + 1 }))

  // Size limits aren't saved; they're added here for every breakpoint.
  const layouts = useMemo(() => {
    const out: ResponsiveLayouts = {}
    for (const [key, items] of Object.entries(layout.layouts))
      out[key] = items.map((l) => ({
        ...l,
        minW: Math.min(MIN_SIZE.w, COLS[key as Breakpoint]),
        minH: MIN_SIZE.h,
        maxH: MAX_H,
      }))
    return out
  }, [layout.layouts])

  const current = layout.layouts[bp] ?? layout.layouts.lg ?? []
  const sizeOf = (id: string) => {
    if (live?.i === id) return { w: live.w, h: live.h, cols }
    const item = current.find((l) => l.i === id)
    return { w: Math.min(item?.w ?? 6, cols), h: item?.h ?? 4, cols }
  }

  const onLayoutChange = (_current: Layout, all: ResponsiveLayouts) => {
    const layouts: SavedLayout['layouts'] = {}
    for (const key of Object.keys(BREAKPOINTS) as Breakpoint[]) {
      const items = all[key]
      if (items) layouts[key] = items.map(({ i, x, y, w, h }): LayoutItem => ({ i, x, y, w, h }))
    }
    // The grid reports its first layout too; keep only real changes.
    if (JSON.stringify(layouts) !== JSON.stringify(layout.layouts)) onChange({ ...layout, layouts })
  }

  // In edit mode the empty cells show behind the cards, with two spare rows under the last card to drag into.
  const rows = bottom(current) + 2

  return (
    <div ref={containerRef} className={cn('ai-grid relative -mx-2', editMode && 'ai-grid-editing')}>
      {mounted && editMode && (
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-0 top-0 grid"
          style={{
            gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
            gridAutoRows: ROW_HEIGHT,
            gap: GAP,
            padding: `0 ${PAD_X}px`,
          }}
        >
          {Array.from({ length: rows * cols }, (_, k) => (
            <div key={k} className="rounded-md border border-dashed border-line" />
          ))}
        </div>
      )}
      {mounted && (
        <Responsive
          width={width}
          breakpoints={BREAKPOINTS}
          cols={COLS}
          layouts={layouts}
          rowHeight={ROW_HEIGHT}
          margin={[GAP, GAP]}
          containerPadding={[PAD_X, 0]}
          style={editMode ? { minHeight: rows * ROW_HEIGHT + (rows - 1) * GAP } : undefined}
          // In edit mode the whole card is the handle; the menu and the resize corner aren't.
          dragConfig={{ enabled: editMode, cancel: '.ai-card-nodrag, .react-resizable-handle' }}
          resizeConfig={{ enabled: editMode, handles: ['se'] }}
          onResize={(_layout, _old, item) => item && setLive({ i: item.i, w: item.w, h: item.h })}
          onResizeStop={(_layout, _old, item) => {
            setLive(null)
            land(item?.i)
          }}
          onDragStop={(_layout, _old, item) => land(item?.i)}
          onLayoutChange={onLayoutChange}
        >
          {layout.cards.map((id, index) => {
            const c = cards.get(id)
            if (!c) return null
            const parsed = parseCardId(id)
            return (
              // --card-index offsets each card's wiggle so they don't move in step.
              <div key={id} style={{ '--card-index': index } as CSSProperties}>
                <WidgetCard
                  cardId={id}
                  title={c.title}
                  explanation={c.explanation}
                  size={sizeOf(id)}
                  editMode={editMode}
                  actions={{
                    onRemove: () => onChange(withoutCard(layout, id)),
                    onWidth: (w) => onChange(withWidth(layout, id, w)),
                    onMove: (dir) => onChange(moved(layout, id, dir)),
                    onEdit: parsed?.kind === 'widget' && c.widget ? () => onEdit(c.widget!) : undefined,
                  }}
                />
                {dropped?.i === id && (
                  <span key={dropped.n} aria-hidden className="ai-drop-ripple" onAnimationEnd={() => setDropped(null)} />
                )}
              </div>
            )
          })}
        </Responsive>
      )}
    </div>
  )
}
