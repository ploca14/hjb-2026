import { useState, type DragEvent } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { useQueryClient } from '@tanstack/react-query'
import { api, unwrap, type Schemas } from '../../app/api'
import { useMe } from '../../app/auth'
import { formatDate, roleLabel } from '../../ui/format'
import { PageHeader } from '../../ui/PageHeader'
import { ErrorBox, Loading } from '../../ui/States'
import { errorText } from '../../ui/errors'
import { FilterBar } from '../series/filters'
import { useSeriesFilters } from '../series/useSeriesFilters'
import { useLookups, useSeriesList, type SeriesListItem, type WorkflowStep } from '../series/queries'
import { completeRefusal, STEP_LABELS } from '../series/steps'
import { ViewSwitch } from '../series/ViewSwitch'

type Column = { key: WorkflowStep | 'Done'; label: string; role: string | null }
const DONE = 'Done' as const

export function KanbanPage() {
  const { filter, machineId, search } = useSeriesFilters()
  const { data, isLoading, error } = useSeriesList({ filter, machineId, search, pageSize: 500, sort: 'StartDate' })
  const { data: lookups } = useLookups()
  const { data: me } = useMe()
  const qc = useQueryClient()
  const navigate = useNavigate()
  const [dragId, setDragId] = useState<number | null>(null)
  const [overCol, setOverCol] = useState<string | null>(null)
  const [busy, setBusy] = useState<number | null>(null)
  const [message, setMessage] = useState<{ tone: 'warn' | 'ok'; text: string } | null>(null)

  const defs = (lookups?.steps ?? []).filter((d) => d.step !== 'CtSimulation').sort((a, b) => a.order - b.order)
  const columns: Column[] = [
    ...(defs.length
      ? defs.map((d) => ({ key: d.step, label: d.displayName, role: d.responsibleRole }))
      : (['DataDownload', 'Contouring', 'Planning', 'Verification', 'RecordAndVerify', 'Start'] as WorkflowStep[]).map((k) => ({ key: k, label: STEP_LABELS[k], role: null }))),
    { key: DONE, label: 'Zahájeno', role: null },
  ]
  const colOf = (s: SeriesListItem) => s.currentStep ?? DONE
  const index = (key: string) => columns.findIndex((c) => c.key === key)

  /** Drag to the next column = complete the current step (all its open states, e.g. QA of every course). */
  async function move(s: SeriesListItem, target: Column['key']) {
    setMessage(null)
    const from = colOf(s)
    if (from === target) return
    const fromIdx = index(from)
    if (from === DONE || index(target) < fromIdx) return setMessage({ tone: 'warn', text: 'Sérii nelze vrátit o krok zpět.' })
    if (index(target) !== fromIdx + 1) return setMessage({ tone: 'warn', text: 'Sérii lze posunout jen o jeden krok dál.' })
    const col = columns[fromIdx]
    const refusal = completeRefusal(me, col.role, col.label)
    if (refusal) return setMessage({ tone: 'warn', text: `Nelze přesunout: ${refusal}` })
    setBusy(s.id)
    try {
      const detail = await unwrap(api.GET('/api/series/{id}', { params: { path: { id: s.id } } }))
      const open = detail.steps.filter((x) => x.step === from && x.status === 'Open')
      let last: Schemas['SeriesDetailDto'] = detail
      for (const st of open)
        last = await unwrap(api.POST('/api/steps/{id}/complete', { params: { path: { id: st.id } }, body: { nextAssigneeUserId: null, reason: null } }))
      qc.setQueryData(['series', 'detail', s.id], last)
      setMessage({ tone: 'ok', text: `${s.lastName} ${s.code}: krok „${col.label}“ dokončen.` })
    } catch (e) {
      setMessage({ tone: 'warn', text: `Nelze přesunout: ${errorText(e)}` })
    } finally {
      setBusy(null)
      qc.invalidateQueries({ queryKey: ['series'] })
      qc.invalidateQueries({ queryKey: ['outbox'] })
    }
  }

  const onDrop = (e: DragEvent, key: Column['key']) => {
    e.preventDefault()
    setOverCol(null)
    const s = data?.items.find((x) => x.id === Number(e.dataTransfer.getData('text/plain')))
    setDragId(null)
    if (s) void move(s, key)
  }

  return (
    <div>
      <PageHeader
        title="Kanban podle kroků"
        subtitle="Přetažením karty do dalšího sloupce dokončíte aktuální krok."
        actions={<ViewSwitch current="kanban" />}
      />
      <FilterBar />
      <div aria-live="polite">
        {message && (
          <div
            className={`mb-3 rounded-md border px-3 py-2 text-sm ${message.tone === 'warn' ? 'border-warn/40 bg-warn-bg text-warn' : 'border-ok/30 bg-ok-bg text-ok'}`}
            role={message.tone === 'warn' ? 'alert' : 'status'}
          >
            {message.text}
          </div>
        )}
      </div>
      {error && <ErrorBox error={error} />}
      {isLoading && <Loading />}
      {data && (
        <div className="-mx-4 flex snap-x gap-3 overflow-x-auto px-4 pb-3 md:mx-0 md:px-0">
          {columns.map((col, ci) => {
            const items = data.items.filter((s) => colOf(s) === col.key)
            const dragged = data.items.find((x) => x.id === dragId)
            const isNext = dragged && index(colOf(dragged)) + 1 === ci
            return (
              <section
                key={col.key}
                aria-label={col.label}
                className={`flex w-72 shrink-0 snap-start flex-col rounded-lg border bg-canvas md:w-auto md:min-w-52 md:flex-1 ${
                  overCol === col.key ? (isNext ? 'border-action ring-2 ring-action' : 'border-warn ring-2 ring-warn') : 'border-line'
                } ${dragged && isNext ? 'border-dashed border-action' : ''}`}
                onDragOver={(e) => {
                  e.preventDefault()
                  setOverCol(col.key)
                }}
                onDragLeave={() => setOverCol((c) => (c === col.key ? null : c))}
                onDrop={(e) => onDrop(e, col.key)}
              >
                <header className="border-b border-line px-3 py-2">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-sm font-bold">{col.label}</h2>
                    <span className="rounded-full bg-white px-2 text-xs font-bold text-muted">{items.length}</span>
                  </div>
                  <div className="text-xs text-muted">{col.role ? (roleLabel[col.role] ?? col.role) : col.key === DONE ? 'všechny kroky hotové' : ''}</div>
                </header>
                <ul className="flex max-h-[calc(100vh-17rem)] min-h-24 flex-col gap-2 overflow-y-auto p-2">
                  {items.map((s) => (
                    <Card
                      key={s.id}
                      s={s}
                      busy={busy === s.id}
                      nextLabel={columns[ci + 1]?.label}
                      onOpen={() => navigate({ to: '/series/$id', params: { id: String(s.id) } })}
                      onNext={columns[ci + 1] ? () => move(s, columns[ci + 1].key) : undefined}
                      onDragStart={(e) => {
                        e.dataTransfer.setData('text/plain', String(s.id))
                        e.dataTransfer.effectAllowed = 'move'
                        setDragId(s.id)
                      }}
                      onDragEnd={() => {
                        setDragId(null)
                        setOverCol(null)
                      }}
                    />
                  ))}
                </ul>
              </section>
            )
          })}
        </div>
      )}
    </div>
  )
}

function Card({
  s,
  busy,
  nextLabel,
  onOpen,
  onNext,
  onDragStart,
  onDragEnd,
}: {
  s: SeriesListItem
  busy: boolean
  nextLabel?: string
  onOpen: () => void
  onNext?: () => void
  onDragStart: (e: DragEvent) => void
  onDragEnd: () => void
}) {
  const cur = s.steps.find((x) => x.step === s.currentStep)
  const late = !!cur?.isLate
  const machines = [...new Set(s.courses.map((c) => c.machineName).filter(Boolean))].join(', ')
  const techs = [...new Set(s.courses.map((c) => c.techniqueName).filter(Boolean))].join(', ')
  return (
    <li
      draggable={!busy}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      onClick={onOpen}
      className={`cursor-grab rounded-md border bg-white p-2.5 text-sm shadow-sm active:cursor-grabbing ${
        late ? 'border-2 border-warn' : 'border-line'
      } ${busy ? 'opacity-50' : ''}`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="truncate font-bold">
            {s.lastName} {s.firstName}
          </div>
          <div className="text-xs text-muted tabular-nums">{s.birthNumber}</div>
        </div>
        <span className="rounded bg-action/10 px-1.5 py-0.5 text-xs font-bold text-action-dark">{s.code}</span>
      </div>
      {(techs || machines) && (
        <div className="mt-1 text-xs text-muted">
          {techs} {machines && `· ${machines}`}
        </div>
      )}
      <div className="mt-1.5 flex items-center justify-between gap-2 text-xs">
        <span className={late ? 'font-bold text-warn' : 'text-muted'}>
          {cur?.dueDate ? `termín ${formatDate(cur.dueDate)}` : s.startDate ? `start ${formatDate(s.startDate)}` : ''}
          {late && ' · po termínu'}
        </span>
        <span className={`truncate ${s.currentAssigneeName ? '' : 'text-muted'}`}>{s.currentStep ? (s.currentAssigneeName ?? 'nepřiřazeno') : ''}</span>
      </div>
      {onNext && s.currentStep && (
        <button
          type="button"
          disabled={busy}
          className="mt-2 w-full rounded border border-line py-1 text-xs font-bold text-action hover:border-action hover:bg-action/5"
          onClick={(e) => {
            e.stopPropagation()
            onNext()
          }}
          title={`Dokončit krok a posunout do „${nextLabel}“`}
        >
          Hotovo → {nextLabel}
        </button>
      )}
    </li>
  )
}
