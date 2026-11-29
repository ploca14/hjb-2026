import { useNavigate } from '@tanstack/react-router'
import { Toggle } from '@ui-sdk/react/toggle'
import { Download } from 'lucide-react'
import { useMe } from '../../app/auth'
import { PageHeader } from '../../components/shell/PageHeader'
import { DataTable, type DataTableColumn } from '../../components/table/DataTable'
import { Avatar } from '../../components/ui/Avatar'
import { Button } from '../../components/ui/Button'
import { FilterChips } from '../../components/ui/FilterChips'
import { Pill, type PillTone } from '../../components/ui/Pill'
import { SearchField } from '../../components/ui/SearchField'
import { StepStrip } from '../../components/ui/StepStrip'
import { qaStripProps } from '../series/qa'
import { cn } from '../../lib/cn'
import { useUrlState, useUrlText } from '../../lib/useUrlState'
import { activeSeries, formatBirthNumber, formatDateShort, relativeDays, searchText } from '../../ui/format'
import { ErrorBox } from '../../ui/States'
import { useLookups, type SeriesListItem, type WorkflowStep } from '../series/queries'
import { currentStepOf, daysBetween, isPhysician, patientsOf, serverToday, STEP_ORDER, useAllList, useStepNames } from './myWork'

type Filter = 'all' | 'mine' | 'others' | 'late' | 'startSoon'

const FILTERS: readonly Filter[] = ['all', 'mine', 'others', 'late', 'startSoon']

const PIPELINE = STEP_ORDER.filter((s) => s !== 'CtSimulation')
const STAGES: readonly (WorkflowStep | '')[] = ['', ...PIPELINE]

const startsSoon = (s: SeriesListItem) => s.daysToStart != null && s.daysToStart >= 0 && s.daysToStart <= 3

const daysWord = (n: number) => `${n} ${n === 1 ? 'den' : n < 5 ? 'dny' : 'dní'}`

/** CSV of what the page shows, in the same columns. */
function exportCsv(rows: SeriesListItem[], stepName: (s: WorkflowStep) => string) {
  const cell = (v: string | number | null | undefined) => `"${String(v ?? '').replaceAll('"', '""')}"`
  const lines = [
    ['Příjmení', 'Jméno', 'RČ', 'Série', 'Kurzy', 'Aktuální krok', 'Řešitel', 'Zahájení'].map(cell).join(';'),
    ...rows.map((s) =>
      [s.lastName, s.firstName, s.birthNumber, s.code, s.courses.map((c) => c.code).join(', '), s.currentStep ? stepName(s.currentStep) : '', s.currentAssigneeName, s.startDate]
        .map(cell)
        .join(';'),
    ),
  ]
  const url = URL.createObjectURL(new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' }))
  const a = Object.assign(document.createElement('a'), { href: url, download: 'moji-pacienti.csv' })
  a.click()
  URL.revokeObjectURL(url)
}

/** Moji pacienti: every active series where I have or had a step (for a physician: the series they contour), and where each one is now. */
export function MyPatientsPage() {
  const navigate = useNavigate()
  const names = useStepNames()
  const { data: me } = useMe()
  const { data: lookups } = useLookups()
  const { data, error, isLoading, isFetching } = useAllList()
  const [filter, setFilter] = useUrlState<Filter>('f', 'all', FILTERS)
  const [stageParam, setStageParam] = useUrlState<WorkflowStep | ''>('krok', '', STAGES)
  const stage = stageParam || null
  const setStage = (step: WorkflowStep | null) => setStageParam(step ?? '')
  const [search, setSearch] = useUrlText('q')

  const today = serverToday(data?.items)
  const physician = isPhysician(me)
  const all = me && data ? patientsOf(data.items, me.id) : []
  const isMine = (s: SeriesListItem) => s.currentAssigneeUserId === me?.id
  const late = (s: SeriesListItem) => s.highlights.hasOverdueStep
  const matches = (s: SeriesListItem, f: Filter) =>
    f === 'all' ? true : f === 'mine' ? isMine(s) : f === 'others' ? !isMine(s) : f === 'late' ? late(s) : startsSoon(s)
  const count = (f: Filter) => (data ? all.filter((s) => matches(s, f)).length : undefined)
  const q = searchText(search)
  const rows = all.filter(
    (s) =>
      matches(s, filter) &&
      (!stage || s.currentStep === stage) &&
      (!q || searchText(`${s.lastName} ${s.firstName} ${s.birthNumber} ${s.code}`).includes(q)),
  )
  const roleOf = (userId: number | null) => lookups?.users.find((u) => u.id === userId)?.roleDisplayName

  const status = (s: SeriesListItem): { tone: PillTone; text: string } => {
    const cur = currentStepOf(s)
    if (cur?.isLate && cur.dueDate) return { tone: 'warn', text: `Zpoždění ${daysWord(daysBetween(cur.dueDate, today))}` }
    if (late(s)) return { tone: 'warn', text: 'Krok po termínu' }
    if (cur?.dueDate && cur.dueDate === today) return { tone: 'caution', text: 'Termín dnes' }
    if (!s.currentAssigneeUserId && s.currentStep) return { tone: 'caution', text: 'Bez řešitele' }
    return { tone: 'ok', text: 'V termínu' }
  }

  const columns: DataTableColumn<SeriesListItem>[] = [
    {
      id: 'patient',
      header: 'Pacient',
      width: 180,
      cell: (s) => (
        <span className="flex min-w-0 flex-col">
          <span className="truncate font-semibold">
            {s.lastName} {s.firstName}
          </span>
          <span className="truncate text-caption text-muted tabular-nums">{formatBirthNumber(s.birthNumber)}</span>
        </span>
      ),
      text: (s) => `${s.lastName} ${s.firstName}, ${formatBirthNumber(s.birthNumber)}`,
      sortValue: (s) => `${s.lastName} ${s.firstName}`,
    },
    {
      id: 'series',
      header: 'Série',
      cell: (s) => {
        const c = s.courses[0]
        return (
          <span className="flex min-w-0 flex-col">
            <span className="truncate font-medium">
              {s.courses.map((x) => x.code).join(', ') || s.code}
              {c?.siteName ? ` · ${c.siteName}` : ''}
            </span>
            <span className="truncate text-caption text-muted">{[c?.techniqueName, c?.machineName].filter(Boolean).join(' · ') || '–'}</span>
          </span>
        )
      },
      text: (s) => `${s.code} ${s.courses.map((x) => [x.code, x.siteName, x.techniqueName, x.machineName].filter(Boolean).join(' ')).join('; ')}`,
    },
    { id: 'steps', header: 'Kroky', width: 150, cell: (s) => <StepStrip steps={s.steps} {...qaStripProps(s.steps, s.courses)} />, text: (s) => s.steps.map((x) => `${x.shortCode} ${x.status}`).join(', ') },
    {
      id: 'current',
      header: 'Aktuální krok',
      width: 150,
      cell: (s) => {
        const cur = currentStepOf(s)
        return s.currentStep ? <Pill tone={cur?.isLate ? 'warn' : isMine(s) ? 'brand' : 'info'}>{names(s.currentStep)}</Pill> : <span className="text-muted">–</span>
      },
      text: (s) => (s.currentStep ? names(s.currentStep) : ''),
      sortValue: (s) => (s.currentStep ? STEP_ORDER.indexOf(s.currentStep) : null),
    },
    {
      id: 'who',
      header: 'Kdo ho má',
      width: 180,
      cell: (s) =>
        s.currentAssigneeName ? (
          <span className="flex min-w-0 items-center gap-2">
            <Avatar name={s.currentAssigneeName} />
            <span className="flex min-w-0 flex-col">
              <span className="truncate font-medium">{s.currentAssigneeName}</span>
              <span className="truncate text-caption text-muted">{isMine(s) ? 'vy' : (roleOf(s.currentAssigneeUserId) ?? '')}</span>
            </span>
          </span>
        ) : (
          <span className="text-muted">{s.currentStep ? 'nepřiřazeno' : '–'}</span>
        ),
      text: (s) => s.currentAssigneeName ?? 'nepřiřazeno',
      sortValue: (s) => s.currentAssigneeName,
    },
    {
      id: 'start',
      header: 'Zahájení',
      width: 110,
      cell: (s) => (
        <span className="flex flex-col">
          <span className="font-medium tabular-nums">{s.startDate ? formatDateShort(s.startDate) : '–'}</span>
          <span className={cn('text-caption', startsSoon(s) ? 'font-medium text-ink' : 'text-muted')}>{relativeDays(s.daysToStart)}</span>
        </span>
      ),
      text: (s) => (s.startDate ? `${formatDateShort(s.startDate)} (${relativeDays(s.daysToStart)})` : ''),
      sortValue: (s) => s.startDate,
    },
    {
      id: 'status',
      header: 'Stav',
      width: 160,
      align: 'end',
      cell: (s) => {
        const st = status(s)
        return <Pill tone={st.tone}>{st.text}</Pill>
      },
      text: (s) => status(s).text,
    },
  ]

  const byStage = (step: WorkflowStep) => all.filter((s) => s.currentStep === step)
  const max = Math.max(1, ...PIPELINE.map((p) => byStage(p).length))

  return (
    <div className="flex flex-col">
      <PageHeader
        title="Moji pacienti"
        subtitle={
          <>
            {data && <span>{activeSeries(all.length)}, </span>}
            <span>{physician ? 'u kterých jste ošetřující lékař' : 'na kterých jste měli nebo máte krok'} · řazeno podle zahájení</span>
            {data && data.total > data.items.length && (
              <span className="font-medium text-ink"> · načteno prvních {data.items.length} z {data.total} sérií</span>
            )}
            {isFetching && !isLoading && <span aria-hidden> · obnovuji…</span>}
          </>
        }
        actions={
          <Button variant="secondary" icon={Download} disabled={rows.length === 0} onClick={() => exportCsv(rows, names)}>
            Export CSV
          </Button>
        }
      />

      {error && (
        <div className="mb-4">
          <ErrorBox error={error} />
        </div>
      )}

      <section aria-labelledby="pipeline-title" className="mb-5 rounded-lg border border-line bg-surface p-4">
        <div className="mb-3 flex items-baseline justify-between gap-3">
          <h2 id="pipeline-title" className="m-0 text-h3 font-semibold text-ink">
            Kde jsou moji pacienti
          </h2>
          <span className="text-caption text-muted">klik na krok vyfiltruje tabulku</span>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
          {PIPELINE.map((step) => {
            const list = byStage(step)
            const mineHere = list.filter(isMine).length
            const atMe = mineHere > 0
            return (
              <Toggle
                key={step}
                aria-label={`${list.length} ${names(step)}`}
                pressed={stage === step}
                onPressedChange={(p) => setStage(p ? step : null)}
                className={cn(
                  'flex cursor-pointer flex-col items-stretch gap-1.5 rounded-md border border-transparent px-3 py-2.5 text-left select-none',
                  'transition-[scale,border-color,background-color] duration-150 ease-out active:scale-[0.98] motion-reduce:transition-none',
                  'outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-ink',
                  'hover:border-line-strong data-pressed:border-ink data-pressed:ring-1 data-pressed:ring-ink',
                  atMe ? 'bg-brand-bg' : 'bg-canvas',
                )}
              >
                <span className="flex items-baseline gap-1.5">
                  <span className="text-h2 font-semibold text-ink tabular-nums">{data ? list.length : '–'}</span>
                  <span className={cn('text-caption', atMe ? 'font-medium text-brand' : 'text-muted')}>{atMe ? `${mineHere} u vás` : ''}</span>
                </span>
                <span className="truncate text-small font-medium text-ink-2">{names(step)}</span>
                <span aria-hidden className="h-1.5 overflow-hidden rounded-full bg-line">
                  <span
                    className={cn('block h-full rounded-full transition-[width] duration-300 ease-out', atMe ? 'bg-brand' : 'bg-line-strong')}
                    style={{ width: `${(list.length / max) * 100}%` }}
                  />
                </span>
              </Toggle>
            )
          })}
        </div>
      </section>

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <FilterChips<Filter>
          label="Filtr pacientů"
          value={filter}
          onValueChange={setFilter}
          className="min-w-0 flex-1"
          options={[
            { value: 'all', label: 'Vše', count: count('all') },
            { value: 'mine', label: 'Čekají na mě', count: count('mine'), hint: 'Aktuální krok série máte přiřazený vy.' },
            { value: 'others', label: 'U kolegů', count: count('others'), hint: 'Série je teď u někoho jiného nebo nepřiřazená.' },
            { value: 'late', label: 'Zpožděné', count: count('late'), hint: 'Některý krok série je po termínu.' },
            { value: 'startSoon', label: 'Začínají do 3 dnů', count: count('startSoon') },
          ]}
        />
        <SearchField label="Hledat v mých pacientech" placeholder="Hledat pacienta, RČ…" value={search} onValueChange={setSearch} className="w-64" />
      </div>

      <DataTable<SeriesListItem>
        label="Moji pacienti"
        columns={columns}
        rows={rows}
        getRowId={(s) => s.id}
        rowLabel={(s) => `${s.lastName} ${s.firstName} ${s.code}`}
        onOpenRow={(s) => void navigate({ to: '/series/$id', params: { id: String(s.id) }, search: { od: 'pacienti' } })}
        rowHref={(s) => `/series/${s.id}?od=pacienti`}
        isRowLate={late}
        loading={isLoading}
        busy={isFetching && !isLoading}
        layout="fixed"
        minAutoWidth={120}
        empty={
          <div className="px-6 py-12 text-center">
            <p className="m-0 text-body font-medium text-ink">{all.length === 0 ? 'Zatím nemáte žádné pacienty' : 'Filtru neodpovídá žádná série'}</p>
            <p className="m-0 mt-1 text-small text-muted">
              {all.length === 0 ? 'Série se tu objeví, jakmile vám někdo přiřadí krok.' : 'Zkuste jiný filtr, krok nebo hledaný text.'}
            </p>
          </div>
        }
      />
    </div>
  )
}
