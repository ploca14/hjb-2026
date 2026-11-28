import { useMemo } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { useQueryClient } from '@tanstack/react-query'
import { AlarmClock } from 'lucide-react'
import { api, unwrap } from '../../app/api'
import { useMe } from '../../app/auth'
import { KanbanBoard, type KanbanColumnDef } from '../../components/kanban/KanbanBoard'
import { SeriesCard } from '../../components/series/SeriesCard'
import { SeriesToolbar } from '../../components/series/SeriesToolbar'
import { ViewSwitch } from '../../components/series/ViewSwitch'
import { PageHeader } from '../../components/shell/PageHeader'
import { toast } from '../../components/ui/toast'
import { ErrorBox, Loading } from '../../ui/States'
import { errorText } from '../../ui/errors'
import { useSeriesFilters } from '../series/useSeriesFilters'
import { useCompleteStep, useLookups, useSeriesList, type SeriesListItem, type WorkflowStep } from '../series/queries'
import { completeRefusal, STEP_LABELS } from '../series/steps'

const DONE = 'Done'
const FALLBACK_STEPS: WorkflowStep[] = ['DataDownload', 'Contouring', 'Planning', 'Verification', 'RecordAndVerify', 'Start']
const SHORT_CODES: Record<string, string> = { DataDownload: 'S', Contouring: 'K', Planning: 'P', Verification: 'O', RecordAndVerify: 'V', Start: 'Z' }

type Column = KanbanColumnDef & { code: string; role: string | null }

const getId = (s: SeriesListItem) => String(s.id)
const getColumn = (s: SeriesListItem) => s.currentStep ?? DONE
const getLabel = (s: SeriesListItem) => `${s.lastName} ${s.firstName} ${s.code}`
const dueOf = (s: SeriesListItem) => s.steps.find((x) => x.step === s.currentStep)?.dueDate ?? s.startDate ?? '9999-12-31'
const isLate = (s: SeriesListItem) => s.highlights.hasOverdueStep || !!s.steps.find((x) => x.step === s.currentStep)?.isLate
const byDue = (a: SeriesListItem, b: SeriesListItem) => dueOf(a).localeCompare(dueOf(b)) || a.lastName.localeCompare(b.lastName, 'cs')

class Refusal extends Error {}

export function KanbanBoardPage() {
  const { filter, machineId, search } = useSeriesFilters()
  const { data, isLoading, error } = useSeriesList({ filter, machineId, search, pageSize: 500, sort: 'StartDate' })
  const { data: lookups } = useLookups()
  const { data: me } = useMe()
  const complete = useCompleteStep()
  const qc = useQueryClient()
  const navigate = useNavigate()

  const columns = useMemo<Column[]>(() => {
    const defs = (lookups?.steps ?? []).filter((d) => d.step !== 'CtSimulation').sort((a, b) => a.order - b.order)
    const steps: Column[] = defs.length
      ? defs.map((d) => ({ id: d.step, label: d.displayName, code: d.shortCode, role: d.responsibleRole ?? null }))
      : FALLBACK_STEPS.map((k) => ({ id: k, label: STEP_LABELS[k], code: SHORT_CODES[k], role: null }))
    return [...steps, { id: DONE, label: 'Zahájeno', code: '✓', role: null }]
  }, [lookups])

  const items = useMemo(() => [...(data?.items ?? [])].sort(byDue), [data])

  function onMoveRequest(cardId: string, from: string, to: string) {
    const s = items.find((x) => getId(x) === cardId)
    const fromIdx = columns.findIndex((c) => c.id === from)
    const toIdx = columns.findIndex((c) => c.id === to)
    const col = columns[fromIdx]
    const refuse = (text: string): never => {
      toast({ tone: 'warn', title: 'Nelze přesunout', description: text })
      throw new Refusal(text)
    }
    if (!s || !col) return refuse('Série na nástěnce není.')
    if (from === DONE || toIdx < fromIdx) refuse('Sérii nelze vrátit o krok zpět.')
    if (toIdx !== fromIdx + 1) refuse(`Sérii lze posunout jen o jeden krok dál, do sloupce „${columns[fromIdx + 1]?.label}“.`)
    const refusal = completeRefusal(me, col.role, col.label)
    if (refusal) refuse(refusal)

    return (async () => {
      try {
        const detail = await unwrap(api.GET('/api/series/{id}', { params: { path: { id: s.id } } }))
        const open = detail.steps.filter((x) => x.step === from && x.status === 'Open')
        for (const st of open) await complete.mutateAsync({ stepId: st.id })
        await qc.invalidateQueries({ queryKey: ['series', 'list'] })
        toast({ tone: 'ok', title: `Krok „${col.label}“ dokončen`, description: `${s.lastName} ${s.firstName} · ${s.code}` })
        return true
      } catch (e) {
        const text = errorText(e)
        toast({ tone: 'warn', title: 'Nelze přesunout', description: text })
        throw new Refusal(text)
      }
    })()
  }

  return (
    <div className="flex h-[calc(100dvh-6rem)] min-h-[32rem] flex-col md:h-[calc(100dvh-3.5rem)]">
      <PageHeader
        title="Kanban podle kroků"
        subtitle="Přetažením karty do dalšího sloupce dokončíte aktuální krok."
        actions={<ViewSwitch current="kanban" />}
      />
      <SeriesToolbar counts={data ? { [filter]: data.total } : undefined} />
      {error && <ErrorBox error={error} />}
      {isLoading && <Loading />}
      {data && (
        <KanbanBoard
          aria-label="Kanban sérií"
          columns={columns}
          items={items}
          getId={getId}
          getColumn={getColumn}
          getLabel={getLabel}
          onMoveRequest={onMoveRequest}
          onOpen={(id) => void navigate({ to: '/series/$id', params: { id } })}
          collapseEmpty
          className="min-h-0 flex-1"
          listClassName="-m-1 min-h-0 flex-1 overflow-x-hidden overflow-y-auto p-1"
          renderColumnHeader={(column, { items: colItems, collapsed }) => {
            const code = (column as Column).code
            const badge = (
              <span aria-hidden className="grid size-6 shrink-0 place-items-center rounded-sm bg-ink text-caption font-semibold text-on-strong">
                {code}
              </span>
            )
            if (collapsed)
              return (
                <header className="flex flex-col items-center gap-2 pt-0.5" title={`${column.label}: žádná série`}>
                  {badge}
                  <span className="text-small text-muted tabular-nums">0</span>
                  <h2 className="text-small font-semibold whitespace-nowrap text-ink-2 [writing-mode:vertical-rl]">{column.label}</h2>
                </header>
              )
            const late = colItems.filter(isLate).length
            return (
              <header className="flex min-w-0 items-center gap-2 px-1 pt-0.5">
                {badge}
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
      )}
    </div>
  )
}
