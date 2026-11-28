import { useMemo, useState } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { useQueryClient } from '@tanstack/react-query'
import { api, unwrap } from '../../app/api'
import { useMe } from '../../app/auth'
import { KanbanBoard, type KanbanColumnDef } from '../../components/kanban/KanbanBoard'
import { SeriesCard } from '../../components/series/SeriesCard'
import { Pill } from '../../components/ui/Pill'
import { PageHeader } from '../../ui/PageHeader'
import { ErrorBox, Loading } from '../../ui/States'
import { errorText } from '../../ui/errors'
import { cn } from '../../lib/cn'
import { FilterBar } from '../series/filters'
import { useSeriesFilters } from '../series/useSeriesFilters'
import { useCompleteStep, useLookups, useSeriesList, type SeriesListItem, type WorkflowStep } from '../series/queries'
import { completeRefusal, STEP_LABELS } from '../series/steps'
import { ViewSwitch } from '../series/ViewSwitch'

const DONE = 'Done'
const FALLBACK_STEPS: WorkflowStep[] = ['DataDownload', 'Contouring', 'Planning', 'Verification', 'RecordAndVerify', 'Start']
const SHORT_CODES: Record<string, string> = { DataDownload: 'S', Contouring: 'K', Planning: 'P', Verification: 'O', RecordAndVerify: 'V', Start: 'Z' }

type Column = KanbanColumnDef & { code: string; role: string | null }
type Notice = { tone: 'warn' | 'ok'; text: string }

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
  const [notice, setNotice] = useState<Notice | null>(null)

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
      setNotice({ tone: 'warn', text })
      throw new Refusal(text)
    }
    if (!s || !col) return refuse('Série na nástěnce není.')
    if (from === DONE || toIdx < fromIdx) refuse('Sérii nelze vrátit o krok zpět.')
    if (toIdx !== fromIdx + 1) refuse(`Sérii lze posunout jen o jeden krok dál, do sloupce „${columns[fromIdx + 1]?.label}“.`)
    const refusal = completeRefusal(me, col.role, col.label)
    if (refusal) refuse(refusal)
    setNotice(null)

    return (async () => {
      try {
        const detail = await unwrap(api.GET('/api/series/{id}', { params: { path: { id: s.id } } }))
        const open = detail.steps.filter((x) => x.step === from && x.status === 'Open')
        for (const st of open) await complete.mutateAsync({ stepId: st.id })
        await qc.invalidateQueries({ queryKey: ['series', 'list'] })
        setNotice({ tone: 'ok', text: `${s.lastName} ${s.code}: krok „${col.label}“ dokončen.` })
        return true
      } catch (e) {
        const text = errorText(e)
        setNotice({ tone: 'warn', text })
        throw new Refusal(text)
      }
    })()
  }

  return (
    <div className="flex min-h-0 flex-col">
      <PageHeader
        title="Kanban podle kroků"
        subtitle="Přetažením karty do dalšího sloupce dokončíte aktuální krok."
        actions={<ViewSwitch current="kanban" />}
      />
      <FilterBar />
      <div aria-live="polite">
        {notice && (
          <div
            role={notice.tone === 'warn' ? 'alert' : 'status'}
            className={cn(
              'mb-3 rounded-md border px-3 py-2 text-body',
              notice.tone === 'warn' ? 'border-warn/40 bg-warn-bg text-ink' : 'border-ok/30 bg-ok-bg text-ink',
            )}
          >
            {notice.tone === 'warn' && <strong className="font-semibold">Nelze přesunout. </strong>}
            {notice.text}
          </div>
        )}
      </div>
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
          listClassName="-m-1 max-h-[calc(100dvh-18rem)] overflow-x-hidden overflow-y-auto p-1"
          renderColumnHeader={(column, { items: colItems }) => {
            const late = colItems.filter(isLate).length
            const code = (column as Column).code
            return (
              <header className="flex flex-wrap items-center gap-x-2 gap-y-1.5 px-1 pt-1">
                <span aria-hidden className="grid size-6 shrink-0 place-items-center rounded-sm bg-ink text-caption font-semibold text-on-strong">
                  {code}
                </span>
                <h2 className="text-h3 font-semibold">{column.label}</h2>
                <span className="text-small text-muted tabular-nums">{colItems.length}</span>
                {late > 0 && (
                  <Pill tone="warn" className="ml-auto">
                    {late} po termínu
                  </Pill>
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
