import { useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState, type CSSProperties, type ReactNode, type Ref } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Responsive, useContainerWidth, type Layout, type ResizeHandleAxis, type ResponsiveLayouts } from 'react-grid-layout'
import 'react-grid-layout/css/styles.css'
import './widgets.css'
import { Check, LayoutGrid, Plus } from 'lucide-react'
import { Button as UiButton } from '@ui-sdk/react/button'
import { accentChain } from 'glimm'
import { GlimmScope, type GlimmScopeHandle } from 'glimm/react'
import { PageHeader } from '../../../components/shell/PageHeader'
import { Button } from '../../../components/ui/Button'
import { ErrorNotice } from '../../admin/pageKit'
import { Bot } from '../Bot'
import { WidgetBuilder, type Available, type StageRect } from './WidgetBuilder'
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
  NEW_CARD,
  normalize,
  parseCardId,
  ROW_HEIGHT,
  widgetId,
  withCard,
  withoutCard,
  withWidth,
} from './layout'
import { loadWidgetRuntime } from './runtime'
import { setLiveSize } from './liveSize'
import { cn } from '../../../lib/cn'
import { WidgetCard } from './WidgetCard'

type CardInfo = { title: string; explanation: string; widget?: WidgetDto }

/** Side padding of the grid. The cells drawn in edit mode use the same numbers as react-grid-layout. */
const PAD_X = 8

/** The glimm band in MOÚ colours only: orange, yellow, azure. */
const MOU_BAND = accentChain(['#f04600', '#ffd600', '#53c0d7'])

/** A new card's size in px on a grid this wide, so the builder's preview is exactly what lands. */
function newCardPx(width: number) {
  const cols = colsFor(width)
  const col = (width - 2 * PAD_X - (cols - 1) * GAP) / cols
  const w = Math.min(NEW_CARD.w, cols)
  return { w: Math.round(col * w + (w - 1) * GAP), h: NEW_CARD.h * ROW_HEIGHT + (NEW_CARD.h - 1) * GAP }
}

/** The card just added: where it flies in from, and `n` to tell two additions apart. */
type Arrival = { id: string; from: StageRect | null; n: number; ready: boolean }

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
  const serverLayout = useMemo(() => (ready ? normalize(saved.data, (id) => cards.has(id)) : null), [ready, saved.data, cards])
  const layout = edited ?? serverLayout

  // Edit mode keeps the layout from before it, for „Zrušit“. Changes made in it are saved once, on „Hotovo“.
  const [before, setBefore] = useState<SavedLayout | null>(null)
  const editMode = before !== null

  // Outside edit mode (adding or removing a card) save 600 ms after the last change.
  const timer = useRef<number | undefined>(undefined)
  const save = useCallback(
    (next: SavedLayout) => {
      qc.setQueryData(['ai-widgets', 'layout'], next)
      window.clearTimeout(timer.current)
      timer.current = window.setTimeout(() => void widgetApi.saveLayout(next).catch(() => {}), 600)
    },
    [qc],
  )
  const update = useCallback(
    (next: SavedLayout) => {
      setEdited(next)
      if (!editMode) save(next)
    },
    [editMode, save],
  )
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

  // The last added card keeps its glimm scope (one WebGL surface at most); `from` is cleared once it has landed.
  const [arrival, setArrival] = useState<Arrival | null>(null)
  const [landed, setLanded] = useState<{ id: string; n: number } | null>(null)
  const [gridWidth, setGridWidth] = useState(0)

  const [dialog, setDialog] = useState<{
    open: boolean
    editing: WidgetDto | null
  }>({ open: false, editing: null })

  // The grid with its charts is the heavy part of the page. Opening the builder changes none of it, so it keeps the
  // same element and doesn't render again: the click that opens the builder stays one cheap frame.
  const onLanded = useCallback((id: string) => {
    setArrival((a) => (a?.id === id ? { ...a, from: null } : a))
    setLanded((l) => ({ id, n: (l?.n ?? 0) + 1 }))
  }, [])
  const onEdit = useCallback((w: WidgetDto) => setDialog({ open: true, editing: w }), [])
  const grid = useMemo(
    () =>
      layout && (
        <Grid
          layout={layout}
          cards={cards}
          editMode={editMode}
          arrival={arrival}
          onLanded={onLanded}
          onWidth={setGridWidth}
          onChange={update}
          onEdit={onEdit}
        />
      ),
    [layout, cards, editMode, arrival, onLanded, update, onEdit],
  )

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
            ? `Mřížka ${COLS.lg} sloupců, řádek ${ROW_HEIGHT} px. Kartu přetáhněte, velikost změníte za roh nebo okraj.`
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
        grid
      )}

      <WidgetBuilder
        open={dialog.open}
        editing={dialog.editing}
        onOpenChange={(open) => setDialog((d) => ({ ...d, open }))}
        available={available}
        cardPx={newCardPx(gridWidth || 1200)}
        cardCells={{ w: Math.min(NEW_CARD.w, colsFor(gridWidth || 1200)), h: NEW_CARD.h }}
        onAddExisting={(id) => {
          if (layout) update(withCard(layout, id))
          setDialog({ open: false, editing: null })
        }}
        onSaved={(w, isNew, from) => {
          qc.setQueryData<WidgetDto[]>(['ai-widgets', 'mine'], (list = []) =>
            isNew ? [...list, w] : list.map((x) => (x.id === w.id ? w : x)),
          )
          void qc.invalidateQueries({
            queryKey: widgetQueryKey(widgetId(w.id)),
          })
          const id = widgetId(w.id)
          if (layout && (isNew || layout.cards.includes(id))) {
            if (isNew) update(withCard(layout, id))
            // It flies once the builder has closed (the page can't scroll while the builder is open).
            setArrival((a) => ({ id, from: isNew ? from : null, n: (a?.n ?? 0) + 1, ready: false }))
          }
        }}
        onClosed={() => setArrival((a) => (a && !a.ready ? { ...a, ready: true } : a))}
        onDeleted={(id) => {
          qc.setQueryData<WidgetDto[]>(['ai-widgets', 'mine'], (list = []) => list.filter((x) => x.id !== id))
          if (layout) update(withoutCard(layout, widgetId(id)))
        }}
      />

      {landed && (
        <LandedToast
          key={landed.n}
          title={cards.get(landed.id)?.title}
          onUndo={() => {
            if (layout) update(withoutCard(layout, landed.id))
            setLanded(null)
          }}
          onClose={() => setLanded(null)}
        />
      )}
    </>
  )
}

function Grid({
  layout,
  cards,
  editMode,
  arrival,
  onLanded,
  onWidth,
  onChange,
  onEdit,
}: {
  layout: SavedLayout
  cards: Map<string, CardInfo>
  editMode: boolean
  arrival: Arrival | null
  onLanded: (id: string) => void
  onWidth: (width: number) => void
  onChange: (next: SavedLayout) => void
  onEdit: (w: WidgetDto) => void
}) {
  const { width, containerRef, mounted } = useContainerWidth()
  useEffect(() => {
    onWidth(width)
  }, [width, onWidth])
  const cols = colsFor(width)
  const bp: Breakpoint = cols === COLS.lg ? 'lg' : cols === COLS.md ? 'md' : 'sm'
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

  // react-grid-layout 2 keeps the size of the card being resized in a ref and draws it only when the grid re-renders,
  // so without a redraw on every move the card jumps from cell to cell behind the pointer. The redraw stops at the
  // grid items: the cards inside are the same elements (below) and their size badge reads liveSize.
  const [, redraw] = useReducer((n: number) => n + 1, 0)
  const cardElements = useMemo(() => {
    const out = new Map<string, ReactNode>()
    const items = layout.layouts[bp] ?? layout.layouts.lg ?? []
    for (const id of layout.cards) {
      const c = cards.get(id)
      if (!c) continue
      const item = items.find((l) => l.i === id)
      const parsed = parseCardId(id)
      out.set(
        id,
        <WidgetCard
          cardId={id}
          title={c.title}
          explanation={c.explanation}
          size={{ w: Math.min(item?.w ?? 6, cols), h: item?.h ?? 4, cols }}
          editMode={editMode}
          actions={{
            onRemove: () => onChange(withoutCard(layout, id)),
            onWidth: (w) => onChange(withWidth(layout, id, w)),
            onMove: (dir) => onChange(moved(layout, id, dir)),
            onEdit: parsed?.kind === 'widget' && c.widget ? () => onEdit(c.widget!) : undefined,
          }}
        />,
      )
    }
    return out
  }, [layout, cards, bp, cols, editMode, onChange, onEdit])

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
          resizeConfig={{ enabled: editMode, handles: RESIZE_HANDLES, handleComponent: resizeHandle }}
          onResize={(_layout, _old, item) => {
            if (item) setLiveSize({ i: item.i, w: item.w, h: item.h })
            redraw()
          }}
          onResizeStop={(_layout, _old, item) => {
            setLiveSize(null)
            land(item?.i)
          }}
          onDragStop={(_layout, _old, item) => land(item?.i)}
          onLayoutChange={onLayoutChange}
        >
          {layout.cards.map((id, index) => {
            const card = cardElements.get(id)
            if (!card) return null
            return (
              // --card-index offsets each card's wiggle so they don't move in step.
              <div key={id} style={{ '--card-index': index } as CSSProperties}>
                {arrival?.id === id ? (
                  <Landing key={arrival.n} from={arrival.from} ready={arrival.ready} onLanded={() => onLanded(id)}>
                    {card}
                  </Landing>
                ) : (
                  card
                )}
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

const RESIZE_HANDLES: ResizeHandleAxis[] = ['se', 'e', 's']

/**
 * Our resize handles: a bracket that follows the card's rounded corner (both directions) and a short bar on the
 * right and bottom edge (one direction). The span is what react-resizable drags, so it keeps its class (the drag
 * config cancels on it) and gets the ref; the inner part is only what you see. Styles in widgets.css.
 */
function resizeHandle(axis: ResizeHandleAxis, ref: Ref<HTMLElement>) {
  return (
    <span ref={ref as Ref<HTMLSpanElement>} aria-hidden className={`react-resizable-handle ai-resize ai-resize-${axis}`}>
      <span className="ai-resize-mark" />
    </span>
  )
}

/** Resolves when a smooth scroll has settled (or after `max` ms where `scrollend` isn't supported). */
function scrollSettled(max = 700) {
  return new Promise<void>((resolve) => {
    const done = () => {
      window.clearTimeout(t)
      window.removeEventListener('scrollend', done, true)
      resolve()
    }
    const t = window.setTimeout(done, max)
    window.addEventListener('scrollend', done, true)
  })
}

/**
 * The card just added: it flies from where the preview was into its place (the place is marked while it's on the
 * way), then one glimm sweep runs over it. Until the builder has closed it waits hidden, with the preview's copy
 * still on screen. Without a preview (an edited widget) only the sweep plays. Reduced motion skips the flight, and
 * glimm skips its sweep on its own.
 */
function Landing({
  from,
  ready,
  onLanded,
  children,
}: {
  from: StageRect | null
  ready: boolean
  onLanded: () => void
  children: ReactNode
}) {
  const flight = useRef<HTMLDivElement>(null)
  const scope = useRef<GlimmScopeHandle>(null)
  const [phase, setPhase] = useState<'waiting' | 'flying' | 'done'>(from ? 'waiting' : 'done')

  useLayoutEffect(() => {
    const el = flight.current
    if (!el || !ready) return
    const item = el.closest<HTMLElement>('.react-grid-item')
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    let cancelled = false
    let anim: Animation | undefined

    void (async () => {
      // The new card goes under the others; bring its place into view first.
      const r = el.getBoundingClientRect()
      if (r.top < 0 || r.bottom > window.innerHeight) {
        el.scrollIntoView({ block: 'nearest', behavior: reduce ? 'auto' : 'smooth' })
        if (!reduce) await scrollSettled()
      }
      if (cancelled) return
      if (from && !reduce) {
        const to = el.getBoundingClientRect()
        setPhase('flying')
        if (item) item.style.zIndex = '4'
        from.ghost?.remove()
        // Moving across the screen: ease-in-out, a bit longer than a UI transition because it travels far.
        anim = el.animate(
          [
            {
              transform: `translate(${from.left - to.left}px, ${from.top - to.top}px) scale(${from.width / to.width}, ${from.height / to.height})`,
              boxShadow: 'var(--shadow-pop)',
              opacity: 1,
            },
            { transform: 'none', boxShadow: 'var(--shadow-card)', opacity: 1 },
          ],
          { duration: 560, easing: 'cubic-bezier(0.77, 0, 0.175, 1)' },
        )
        await anim.finished.catch(() => {})
        if (item) item.style.zIndex = ''
      }
      if (cancelled) return
      from?.ghost?.remove()
      setPhase('done')
      scope.current?.play({})
      onLanded()
    })()

    return () => {
      cancelled = true
      anim?.cancel()
      if (item) item.style.zIndex = ''
    }
    // Once per arrival (the parent keys this by it), when the builder has closed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready])

  return (
    <div className={cn('ai-landing h-full', phase !== 'done' && 'ai-landing-flying')}>
      <div ref={flight} className={cn('h-full origin-top-left rounded-lg', phase === 'waiting' && 'opacity-0')}>
        <GlimmScope ref={scope} palette={MOU_BAND} curve={0.06} bandTight={34} direction="ttb" style={{ height: '100%', borderRadius: 'var(--radius-lg)' }}>
          {children}
        </GlimmScope>
      </div>
    </div>
  )
}

/** „Widget je na nástěnce · Vrátit“, bottom centre where the builder was; it hides after 6 s. */
function LandedToast({ title, onUndo, onClose }: { title?: string; onUndo: () => void; onClose: () => void }) {
  useEffect(() => {
    const t = window.setTimeout(onClose, 6000)
    return () => window.clearTimeout(t)
  }, [onClose])
  return (
    <div role="status" className="ai-landed-toast fixed bottom-6 left-1/2 z-50 flex -translate-x-1/2 items-center gap-3 rounded-full bg-ink py-1.5 pr-2 pl-1.5 text-small text-on-strong shadow-pop">
      <Bot size={28} />
      <span className="max-w-[40ch] truncate">{title ? `„${title}“ je na nástěnce.` : 'Widget je na nástěnce.'}</span>
      <UiButton
        onClick={onUndo}
        className="h-7 cursor-pointer rounded-full border-0 bg-transparent px-2.5 text-small font-medium text-on-strong underline-offset-2 outline-none hover:bg-ink-2 focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-on-strong"
      >
        Vrátit
      </UiButton>
    </div>
  )
}
