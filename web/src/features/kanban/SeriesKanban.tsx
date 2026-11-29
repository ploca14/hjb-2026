import { useMemo, useRef, useState } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { AnimatePresence, motion } from 'motion/react'
import { AlarmClock } from 'lucide-react'
import { api, unwrap, type Schemas } from '../../app/api'
import { useMe } from '../../app/auth'
import { KanbanBoard, KanbanSkeleton, type KanbanColumnDef } from '../../components/kanban/KanbanBoard'
import { SeriesCard } from '../../components/series/SeriesCard'
import { toast } from '../../components/ui/toast'
import { cn } from '../../lib/cn'
import { ErrorBox } from '../../ui/States'
import { errorText } from '../../ui/errors'
import { useSeriesFilters } from '../series/useSeriesFilters'
import { reopenSteps, useLookups, useSeriesList, type SeriesListItem, type WorkflowStep } from '../series/queries'
import { ReopenStepDialog } from '../series/ReopenStepDialog'
import { completeRefusal, reopenRefusal, STEP_LABELS } from '../series/steps'
import { useVisibleSeries } from '../classic/columnFilters'

const DONE = 'Done'
const FALLBACK_STEPS: WorkflowStep[] = ['DataDownload', 'Contouring', 'Planning', 'Verification', 'RecordAndVerify', 'Start']
const SHORT_CODES: Record<string, string> = { DataDownload: 'S', Contouring: 'K', Planning: 'P', Verification: 'O', RecordAndVerify: 'V', Start: 'Z' }

type Column = KanbanColumnDef & { code: string; role: string | null }
type ListResponse = Schemas['SeriesListResponse']
type MoveVars = { series: SeriesListItem; from: string; to: string; stepLabel: string }
type ReopenVars = { series: SeriesListItem; step: WorkflowStep; stepLabel: string; reason: string }
/** A card dropped one column back waits for the dialog: confirm resolves the move, cancel refuses it (the card goes back). */
type ReopenRequest = { series: SeriesListItem; step: WorkflowStep; stepLabel: string; settle: (ok: boolean, error?: unknown) => void }

const LIST_KEY = ['series', 'list']

const getId = (s: SeriesListItem) => String(s.id)
const getColumn = (s: SeriesListItem) => s.currentStep ?? DONE
const getLabel = (s: SeriesListItem) => `${s.lastName} ${s.firstName} ${s.code}`
const dueOf = (s: SeriesListItem) => s.steps.find((x) => x.step === s.currentStep)?.dueDate ?? s.startDate ?? '9999-12-31'
const isLate = (s: SeriesListItem) => s.highlights.hasOverdueStep || !!s.steps.find((x) => x.step === s.currentStep)?.isLate
const byDue = (a: SeriesListItem, b: SeriesListItem) => dueOf(a).localeCompare(dueOf(b)) || a.lastName.localeCompare(b.lastName, 'cs')

/** What the list will say once the server has completed the step: the card shows it right away. */
function advanced(s: SeriesListItem, from: string, to: string): SeriesListItem {
  const next = to === DONE ? null : (to as WorkflowStep)
  const nextStep = s.steps.find((x) => x.step === next)
  return {
    ...s,
    currentStep: next,
    currentAssigneeUserId: nextStep?.assigneeUserId ?? null,
    currentAssigneeName: nextStep?.assigneeName ?? null,
    steps: s.steps.map((x) =>
      x.step === from ? { ...x, status: 'Done', isLate: false } : x.step === next && x.status === 'Pending' ? { ...x, status: 'Open' } : x,
    ),
  }
}

/** The step a card goes back to: the last done one (the strip is in step order; CT simulace is not on it). */
const reopenTarget = (s: SeriesListItem): WorkflowStep | null => s.steps.filter((x) => x.status === 'Done').at(-1)?.step ?? null

/** What the list will say once the server has reopened `step`: it is current again, the step after it waits. */
function retreated(s: SeriesListItem, step: WorkflowStep): SeriesListItem {
  const back = s.steps.find((x) => x.step === step)
  return {
    ...s,
    currentStep: step,
    currentAssigneeUserId: back?.assigneeUserId ?? null,
    currentAssigneeName: back?.assigneeName ?? null,
    steps: s.steps.map((x) =>
      x.step === step ? { ...x, status: 'Open' } : x.status === 'Open' ? { ...x, status: 'Pending', isLate: false } : x,
    ),
  }
}

type QueryClient = ReturnType<typeof useQueryClient>

/**
 * Returned from onSettled, so the mutation (and the card's pending state) lasts until the list has the server's data:
 * the card doesn't move again after it settles, and the refetch bar doesn't flash after every drop.
 */
const invalidateAfterStepChange = (qc: QueryClient) =>
  Promise.all([['series'], ['history'], ['integration-log'], ['outbox']].map((key) => qc.invalidateQueries({ queryKey: key })))

function useReopenSeries() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ series, step, stepLabel, reason }: ReopenVars) => {
      const detail = await unwrap(api.GET('/api/series/{id}', { params: { path: { id: series.id } } }))
      // A forward drop completes every open Verification course at once; going back reopens all of them.
      const done = detail.steps.filter((x) => x.step === step && x.status === 'Done')
      if (!done.length) throw new Error(`Krok „${stepLabel}“ není hotový, není co vracet.`)
      await reopenSteps(
        done.map((x) => x.id),
        reason,
      )
    },
    onMutate: async ({ series, step }) => {
      await qc.cancelQueries({ queryKey: LIST_KEY })
      const snapshot = qc.getQueriesData<ListResponse>({ queryKey: LIST_KEY })
      qc.setQueriesData<ListResponse>({ queryKey: LIST_KEY }, (old) =>
        old ? { ...old, items: old.items.map((s) => (s.id === series.id ? retreated(s, step) : s)) } : old,
      )
      return { snapshot }
    },
    onError: (error, _vars, context) => {
      for (const [key, data] of context?.snapshot ?? []) qc.setQueryData(key, data)
      toast({ tone: 'warn', title: 'Krok se nepodařilo vrátit', description: errorText(error) })
    },
    onSuccess: (_data, { series, stepLabel }) => {
      toast({ tone: 'ok', title: 'Krok vrácen', description: `${stepLabel} · ${series.lastName} ${series.firstName} · ${series.code}` })
    },
    onSettled: () => invalidateAfterStepChange(qc),
  })
}

function useMoveSeries() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ series, from, stepLabel }: MoveVars) => {
      const detail = await unwrap(api.GET('/api/series/{id}', { params: { path: { id: series.id } } }))
      const open = detail.steps.filter((x) => x.step === from && x.status === 'Open')
      if (!open.length) throw new Error(`Krok „${stepLabel}“ nemá nic otevřeného k dokončení.`)
      for (const st of open)
        await unwrap(api.POST('/api/steps/{id}/complete', { params: { path: { id: st.id } }, body: { nextAssigneeUserId: null, reason: null } }))
    },
    onMutate: async ({ series, from, to }) => {
      await qc.cancelQueries({ queryKey: LIST_KEY })
      const snapshot = qc.getQueriesData<ListResponse>({ queryKey: LIST_KEY })
      qc.setQueriesData<ListResponse>({ queryKey: LIST_KEY }, (old) =>
        old ? { ...old, items: old.items.map((s) => (s.id === series.id ? advanced(s, from, to) : s)) } : old,
      )
      return { snapshot }
    },
    onError: (error, _vars, context) => {
      for (const [key, data] of context?.snapshot ?? []) qc.setQueryData(key, data)
      toast({ tone: 'warn', title: 'Přesun se nepovedl', description: errorText(error) })
    },
    onSuccess: (_data, { series, stepLabel }) => {
      toast({ tone: 'ok', title: `Krok „${stepLabel}“ dokončen`, description: `${series.lastName} ${series.firstName} · ${series.code}` })
    },
    onSettled: () => invalidateAfterStepChange(qc),
  })
}

function RefetchBar({ show }: { show: boolean }) {
  return (
    <AnimatePresence>
      {show && (
        <motion.div
          aria-hidden
          title="Aktualizuji…"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2, ease: [0.23, 1, 0.32, 1] }}
          className="pointer-events-none absolute inset-x-0 top-0 z-30 h-0.5 overflow-hidden rounded-full"
        >
          {/* CSS keyframes, not Motion's `x`: the sweep plays during the refetch re-render and must not stall. */}
          <span className="absolute inset-0 hidden bg-brand/50 motion-reduce:block" />
          <span className="absolute inset-y-0 w-1/3 animate-sweep rounded-full bg-brand motion-reduce:hidden" />
        </motion.div>
      )}
    </AnimatePresence>
  )
}

/** The kanban board body (no header, no toolbar): reads the URL filters itself, reports moves with toasts. Grows with its cards. */
export function SeriesKanban() {
  const { filter, machineId, search } = useSeriesFilters()
  const { data, isLoading, isFetching, isPlaceholderData, error } = useSeriesList({ filter, machineId, search, pageSize: 500, sort: 'StartDate' })
  const { data: lookups } = useLookups()
  const { data: me } = useMe()
  const move = useMoveSeries()
  const reopen = useReopenSeries()
  const navigate = useNavigate()
  const [reopenRequest, setReopenRequest] = useState<ReopenRequest | null>(null)
  const [reopenOpen, setReopenOpen] = useState(false)
  // The request the open dialog answers; cleared once settled, so the close after a confirm can't also refuse the move.
  const pendingReopen = useRef<ReopenRequest | null>(null)

  const columns = useMemo<Column[]>(() => {
    const defs = (lookups?.steps ?? []).filter((d) => d.step !== 'CtSimulation').sort((a, b) => a.order - b.order)
    const steps: Column[] = defs.length
      ? defs.map((d) => ({ id: d.step, label: d.displayName, code: d.shortCode, role: d.responsibleRole ?? null }))
      : FALLBACK_STEPS.map((k) => ({ id: k, label: STEP_LABELS[k], code: SHORT_CODES[k], role: null }))
    return [...steps, { id: DONE, label: 'Zahájeno', code: '✓', role: null }]
  }, [lookups])

  // The table's column filters and quick counts filter the board too, so both views show the same series.
  const visible = useVisibleSeries(data?.items)
  const items = useMemo(() => [...visible].sort(byDue), [visible])
  const byCard = useMemo(() => new Map(items.map((s) => [getId(s), s])), [items])
  const labelOf = (id: string) => columns.find((c) => c.id === id)?.label ?? id
  const indexOf = (id: string) => columns.findIndex((c) => c.id === id)

  /** Back is one step: to the column of the last done step (a not-applicable QA column in between is skipped). */
  function backRefusal(series: SeriesListItem | undefined, fromIdx: number, toIdx: number): string | null {
    const target = series ? reopenTarget(series) : null
    const targetIdx = target ? indexOf(target) : -1
    if (targetIdx < 0 || targetIdx >= fromIdx) return 'Série nemá hotový krok, který by šel vrátit.'
    if (toIdx !== targetIdx) return `Jen o jeden krok zpět, do sloupce „${columns[targetIdx].label}“.`
    return reopenRefusal(me, columns[targetIdx].role, columns[targetIdx].label)
  }

  function moveRefusal(cardId: string, from: string, to: string): string | null {
    const fromIdx = indexOf(from)
    const toIdx = indexOf(to)
    const col = columns[fromIdx]
    if (!col || toIdx < 0) return 'Sloupec na nástěnce není.'
    if (toIdx < fromIdx) return backRefusal(byCard.get(cardId), fromIdx, toIdx)
    if (toIdx !== fromIdx + 1) return `Jen o jeden krok dál, do sloupce „${columns[fromIdx + 1]?.label}“.`
    return completeRefusal(me, col.role, col.label)
  }

  /** A card dropped one column back asks for the reason first; until then it waits, pending, in the new column. */
  function requestReopen(series: SeriesListItem, step: WorkflowStep) {
    return new Promise<boolean>((resolve, reject) => {
      const request: ReopenRequest = {
        series,
        step,
        stepLabel: labelOf(step),
        settle: (ok, error) => {
          if (pendingReopen.current !== request) return
          pendingReopen.current = null
          setReopenOpen(false)
          if (ok) resolve(true)
          else reject(error ?? new Error('Vrácení kroku zrušeno.'))
        },
      }
      pendingReopen.current?.settle(false)
      pendingReopen.current = request
      setReopenRequest(request)
      setReopenOpen(true)
    })
  }

  function onMoveRequest(cardId: string, from: string, to: string) {
    const series = byCard.get(cardId)
    const reason = series ? moveRefusal(cardId, from, to) : 'Série na nástěnce není.'
    if (!series || reason) {
      toast({ tone: 'warn', title: 'Nelze přesunout', description: reason ?? undefined })
      throw new Error(reason ?? 'Nelze přesunout.')
    }
    const settled =
      indexOf(to) < indexOf(from)
        ? requestReopen(series, to as WorkflowStep)
        : move.mutateAsync({ series, from, to, stepLabel: labelOf(from) }).then(() => true)
    return settled.catch((e: unknown) => {
      throw new Error(errorText(e))
    })
  }

  const confirmReopen = (reason: string) => {
    const request = pendingReopen.current
    if (!request) return Promise.resolve()
    return reopen.mutateAsync({ series: request.series, step: request.step, stepLabel: request.stepLabel, reason }).then(
      () => request.settle(true),
      (e: unknown) => request.settle(false, e),
    )
  }

  if (isLoading) return <KanbanSkeleton columns={columns} />
  if (!data) return error ? <ErrorBox error={error} /> : null

  return (
    <div className="relative">
      {error && <ErrorBox error={error} />}
      <RefetchBar show={isFetching && !move.isPending && !reopen.isPending} />
      <KanbanBoard
        aria-label="Kanban sérií"
        columns={columns}
        items={items}
        getId={getId}
        getColumn={getColumn}
        getLabel={getLabel}
        moveRefusal={moveRefusal}
        onMoveRequest={onMoveRequest}
        onRefusedDrop={(_cardId, column, reason) => toast({ tone: 'warn', title: `Do sloupce „${labelOf(column)}“ nelze`, description: reason })}
        allowedHint={(column, from) =>
          indexOf(column.id) < indexOf(from) ? `Pusťte sem: vrátí krok „${column.label}“` : `Pusťte sem: dokončí krok „${labelOf(from)}“`
        }
        onOpen={(id) => void navigate({ to: '/series/$id', params: { id } })}
        emptyLabel="Žádné série"
        className={cn('transition-opacity duration-200 ease-(--ease-out)', isPlaceholderData && 'opacity-60')}
        renderColumnHeader={(column, { items: colItems }) => {
          const late = colItems.filter(isLate).length
          return (
            <header className="flex min-w-0 items-center gap-2 px-1 pt-0.5">
              <span aria-hidden className="grid size-6 shrink-0 place-items-center rounded-sm bg-ink text-caption font-semibold text-on-strong">
                {(column as Column).code}
              </span>
              <h2 className="min-w-0 truncate text-body font-semibold" title={column.label}>
                {column.label}
              </h2>
              <span className="text-small text-muted tabular-nums">{colItems.length}</span>
              {late > 0 && (
                <span
                  title={`${late} po termínu`}
                  className="ml-auto inline-flex shrink-0 items-center gap-1 rounded-full bg-warn-bg py-0.5 pr-2 pl-1.5 text-caption font-medium text-ink tabular-nums"
                >
                  <AlarmClock aria-hidden size={12} className="text-warn" />
                  {late}
                  <span className="sr-only"> po termínu</span>
                </span>
              )}
            </header>
          )
        }}
        renderCard={(s) => <SeriesCard series={s} />}
      />
      <ReopenStepDialog
        open={reopenOpen}
        onOpenChange={(open) => {
          if (!open) pendingReopen.current?.settle(false)
        }}
        stepLabel={reopenRequest?.stepLabel ?? ''}
        seriesLabel={reopenRequest ? `${reopenRequest.series.lastName} ${reopenRequest.series.firstName} · ${reopenRequest.series.code}` : ''}
        onConfirm={confirmReopen}
      />
    </div>
  )
}
