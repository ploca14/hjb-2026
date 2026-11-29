import { useNavigate } from '@tanstack/react-router'
import { CheckboxGroup } from '@ui-sdk/react/checkbox'
import { Check, UserPlus } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { useAppToday } from '../../app/auth'
import { PageHeader } from '../../components/shell/PageHeader'
import { DataTable, type DataTableColumn } from '../../components/table/DataTable'
import { Avatar } from '../../components/ui/Avatar'
import { Button } from '../../components/ui/Button'
import { FilterChips } from '../../components/ui/FilterChips'
import { KpiTile } from '../../components/ui/KpiTile'
import { SearchField } from '../../components/ui/SearchField'
import { StepStrip } from '../../components/ui/StepStrip'
import { cn } from '../../lib/cn'
import { useUrlState, useUrlText } from '../../lib/useUrlState'
import { formatBirthNumber, formatDateShort, formatLongDate, relativeDays, searchText } from '../../ui/format'
import { ErrorBox } from '../../ui/States'
import { Checkbox } from '../admin/pageKit'
import { CompleteTaskDialog } from './CompleteTaskDialog'
import { HandoverDialog } from './HandoverDialog'
import { DUE_GROUPS, isPhysician, noContouringDate, rvDueSoon, useMyTasks, useStepNames, type DueGroup, type Task } from './myWork'

type Filter = 'all' | DueGroup | 'startSoon' | 'noNext' | 'rv' | 'noContour'
const FILTERS: readonly Filter[] = ['all', ...DUE_GROUPS.map((g) => g.id), 'startSoon', 'noNext', 'rv', 'noContour']

const startsSoon = (t: Task) => t.series.daysToStart != null && t.series.daysToStart >= 0 && t.series.daysToStart <= 3

const matches = (t: Task, f: Filter) =>
  f === 'all' ? true : f === 'startSoon' ? startsSoon(t) : f === 'noNext' ? !!t.next && !t.next.assigneeUserId : f === 'rv' ? rvDueSoon(t) : f === 'noContour' ? noContouringDate(t) : t.group === f

const lateText = (n: number) => `po termínu ${n} ${n === 1 ? 'den' : n < 5 ? 'dny' : 'dní'}`

/**
 * Moje konturace (Moje úkoly for other roles): the open steps assigned to me, grouped by due date, with „Hotovo“
 * and a hand-over of several at once. Built from the `Mine` list, so it needs no API of its own.
 */
export function MyTasksPage() {
  const navigate = useNavigate()
  const today = useAppToday()
  const names = useStepNames()
  const { tasks, me, error, isLoading, isFetching, data } = useMyTasks()
  const [filter, setFilter] = useUrlState<Filter>('f', 'all', FILTERS)
  const [search, setSearch] = useUrlText('q')
  const [selected, setSelected] = useState<string[]>([])
  const [completing, setCompleting] = useState<Task | null>(null)
  const [handover, setHandover] = useState(false)

  const physician = isPhysician(me)
  const title = physician ? 'Moje konturace' : 'Moje úkoly'
  const all = tasks ?? []
  const oneStep = new Set(all.map((t) => t.step.step)).size <= 1
  const q = searchText(search)
  const shown = all.filter(
    (t) => matches(t, filter) && (!q || searchText(`${t.series.lastName} ${t.series.firstName} ${t.series.birthNumber} ${t.series.code}`).includes(q)),
  )
  const count = (f: Filter) => (tasks ? all.filter((t) => matches(t, f)).length : undefined)
  const kpi = (f: Filter) => ({ pressed: filter === f, onPressedChange: (p: boolean) => setFilter(p ? f : 'all') })
  const selectedHere = selected.filter((k) => all.some((t) => t.key === k))

  const columns: DataTableColumn<Task>[] = [
    {
      id: 'select',
      header: '',
      width: 44,
      cell: (t) => (
        <KeepRowClosed>
          <Checkbox value={t.key} aria-label={`Vybrat ${t.series.lastName} ${t.series.firstName} ${t.series.code}`} />
        </KeepRowClosed>
      ),
      text: () => '',
    },
    {
      id: 'patient',
      header: 'Pacient',
      width: 190,
      cell: (t) => (
        <span className="flex min-w-0 flex-col">
          <span className="truncate font-semibold">
            {t.series.lastName} {t.series.firstName}
          </span>
          <span className="truncate text-caption text-muted tabular-nums">
            {formatBirthNumber(t.series.birthNumber)} · série {t.series.code}
          </span>
          {physician && noContouringDate(t) && <span className="truncate text-caption font-medium text-warn">bez zakreslení</span>}
        </span>
      ),
      text: (t) => `${t.series.lastName} ${t.series.firstName}, ${formatBirthNumber(t.series.birthNumber)}, série ${t.series.code}`,
      sortValue: (t) => `${t.series.lastName} ${t.series.firstName}`,
    },
    {
      id: 'course',
      header: 'Kurz · lokalita',
      cell: (t) => {
        const c = t.series.courses[0]
        return (
          <span className="flex min-w-0 flex-col">
            <span className="truncate font-medium">
              {t.series.courses.map((x) => x.code).join(', ') || '–'}
              {c?.siteName ? ` · ${c.siteName}` : ''}
            </span>
            <span className="truncate text-caption text-muted">
              {[c?.techniqueName, c?.machineName, t.series.ctSimulationDate && `CT ${formatDateShort(t.series.ctSimulationDate)}`].filter(Boolean).join(' · ') || '–'}
            </span>
          </span>
        )
      },
      text: (t) => t.series.courses.map((x) => [x.code, x.siteName, x.techniqueName, x.machineName].filter(Boolean).join(' ')).join('; '),
    },
    ...(oneStep
      ? []
      : [{ id: 'step', header: 'Krok', width: 120, cell: (t: Task) => names(t.step.step), text: (t: Task) => names(t.step.step) }]),
    {
      id: 'due',
      header: physician ? 'Zakreslit do' : 'Termín',
      width: 130,
      cell: (t) => (
        <span className="flex flex-col">
          <span className={cn('font-semibold tabular-nums', t.step.isLate && 'text-warn')}>{t.step.dueDate ? formatDateShort(t.step.dueDate) : '–'}</span>
          <span className={cn('text-caption', t.step.isLate ? 'text-warn' : t.step.dueDate ? 'text-muted' : 'font-medium text-warn')}>
            {t.step.isLate && t.dueIn != null ? lateText(-t.dueIn) : t.dueIn != null ? relativeDays(t.dueIn) : physician ? 'chybí datum' : 'bez termínu'}
          </span>
        </span>
      ),
      text: (t) => (t.step.dueDate ? `${formatDateShort(t.step.dueDate)}${t.step.isLate ? ', po termínu' : ''}` : 'bez termínu'),
      sortValue: (t) => t.step.dueDate,
    },
    {
      id: 'start',
      header: 'Zahájení',
      width: 110,
      cell: (t) => (
        <span className="flex flex-col">
          <span className="font-medium tabular-nums">{t.series.startDate ? formatDateShort(t.series.startDate) : '–'}</span>
          <span className={cn('text-caption', startsSoon(t) ? 'font-medium text-ink' : 'text-muted')}>{relativeDays(t.series.daysToStart)}</span>
          {rvDueSoon(t) && t.rvIn != null && (
            <span className="text-caption font-medium text-warn">R&V {t.rvIn < 0 ? 'po termínu' : t.rvIn === 0 ? 'dnes' : 'zítra'}</span>
          )}
        </span>
      ),
      text: (t) => (t.series.startDate ? `${formatDateShort(t.series.startDate)} (${relativeDays(t.series.daysToStart)})` : ''),
      sortValue: (t) => t.series.startDate,
    },
    { id: 'steps', header: 'Kroky', width: 150, cell: (t) => <StepStrip steps={t.series.steps} />, text: (t) => t.series.steps.map((x) => `${x.shortCode} ${x.status}`).join(', ') },
    {
      id: 'next',
      header: 'Další krok',
      width: 150,
      cell: (t) =>
        t.next ? (
          <span className="flex min-w-0 items-center gap-2">
            {t.next.assigneeName && <Avatar name={t.next.assigneeName} />}
            <span className="flex min-w-0 flex-col">
              <span className={cn('truncate', !t.next.assigneeName && 'text-muted')}>{t.next.assigneeName ?? 'nepřiřazen'}</span>
              <span className="truncate text-caption text-muted">{names(t.next.step)}</span>
            </span>
          </span>
        ) : (
          <span className="text-muted">–</span>
        ),
      text: (t) => (t.next ? `${names(t.next.step)}: ${t.next.assigneeName ?? 'nepřiřazen'}` : ''),
    },
    {
      id: 'action',
      header: '',
      width: 124,
      align: 'end',
      cell: (t) => (
        <KeepRowClosed>
          <Button size="sm" variant="secondary" icon={Check} aria-label={`Hotovo ${t.series.lastName} ${t.series.code}`} onClick={() => setCompleting(t)}>
            Hotovo
          </Button>
        </KeepRowClosed>
      ),
      text: () => '',
    },
  ]

  const groups = DUE_GROUPS.map((g) => ({ ...g, label: g.id === 'undated' && physician ? 'Bez data zakreslení' : g.label, rows: shown.filter((t) => t.group === g.id) })).filter((g) => g.rows.length > 0)

  return (
    <div className="flex flex-col">
      <PageHeader
        title={title}
        subtitle={
          <>
            <span>{formatLongDate(today)}</span>
            {tasks && <span> · {tasks.length === 1 ? '1 otevřený krok' : `${tasks.length} otevřených kroků`} přiřazených vám · řazeno podle termínu</span>}
            {data && data.total > data.items.length && (
              <span className="font-medium text-ink"> · načteno prvních {data.items.length} z {data.total} sérií</span>
            )}
            {isFetching && !isLoading && <span aria-hidden> · obnovuji…</span>}
          </>
        }
        actions={
          <Button variant="secondary" icon={UserPlus} disabled={all.length === 0} onClick={() => setHandover(true)}>
            {selectedHere.length ? `Předat vybrané (${selectedHere.length})` : 'Předat kolegovi'}
          </Button>
        }
      />

      {error && (
        <div className="mb-4">
          <ErrorBox error={error} />
        </div>
      )}

      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-5">
        <KpiTile tone="warn" title="Po termínu" value={count('late') ?? '–'} hint={physician ? 'kontura měla být hotová' : 'krok měl být hotový'} {...kpi('late')} />
        <KpiTile title="Termín dnes" value={count('today') ?? '–'} hint="dokončit dnes" {...kpi('today')} />
        <KpiTile title="Do 7 dní" value={count('week') ?? '–'} hint="termín v příštím týdnu" {...kpi('week')} />
        {physician ? (
          <KpiTile tone="warn" title="Bez zakreslení" value={count('noContour') ?? '–'} hint="série bez data zakreslení" {...kpi('noContour')} />
        ) : (
          <KpiTile tone="warn" title="Do R&V dnes a zítra" value={count('rv') ?? '–'} hint="zadat plán do R&V (OVS)" {...kpi('rv')} />
        )}
        <KpiTile tone="brand" title="Zahájení do 3 dnů" value={count('startSoon') ?? '–'} hint="pacient brzy začíná léčbu" {...kpi('startSoon')} />
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <FilterChips<Filter>
          label="Filtr úkolů"
          value={filter}
          onValueChange={setFilter}
          className="min-w-0 flex-1"
          options={[
            { value: 'all', label: 'Vše', count: count('all') },
            { value: 'late', label: 'Po termínu', count: count('late') },
            { value: 'undated', label: physician ? 'Bez data zakreslení' : 'Bez termínu', count: count('undated'), hint: 'Krok nemá termín. U konturace chybí datum zakreslení v sérii.' },
            { value: 'noNext', label: 'Bez dalšího řešitele', count: count('noNext'), hint: 'Další krok po tomto ještě nikdo nemá. Při „Hotovo“ ho můžete rovnou předat.' },
          ]}
        />
        <SearchField label="Hledat v mých úkolech" placeholder="Hledat pacienta, RČ…" value={search} onValueChange={setSearch} className="w-64" />
      </div>

      <CheckboxGroup value={selected} onValueChange={setSelected} allValues={shown.map((t) => t.key)} aria-label="Vybrané úkoly">
        {selectedHere.length > 0 && (
          <div className="mb-3 flex flex-wrap items-center gap-3 rounded-lg border border-line bg-surface px-4 py-2.5 shadow-card">
            <label className="inline-flex cursor-pointer items-center gap-2 text-small font-medium">
              <Checkbox parent aria-label="Vybrat všechny zobrazené úkoly" />
              Vybrat vše
            </label>
            <span className="text-small text-muted" aria-live="polite">
              Vybráno <b className="text-ink tabular-nums">{selectedHere.length}</b> z {all.length}
            </span>
            <span className="ml-auto flex gap-2">
              <Button size="sm" variant="ghost" onClick={() => setSelected([])}>
                Zrušit výběr
              </Button>
              <Button size="sm" icon={UserPlus} onClick={() => setHandover(true)}>
                Předat vybrané
              </Button>
            </span>
          </div>
        )}

        {isLoading ? (
          <DataTable<Task> label={title} columns={columns} rows={[]} getRowId={(t) => t.key} loading layout="fixed" />
        ) : groups.length === 0 ? (
          <div className="rounded-lg border border-line bg-surface px-6 py-12 text-center">
            <p className="m-0 text-body font-medium text-ink">{all.length === 0 ? 'Nemáte žádný otevřený krok' : 'Filtru neodpovídá žádný úkol'}</p>
            <p className="m-0 mt-1 text-small text-muted">
              {all.length === 0 ? 'Až vám někdo předá konturaci nebo jiný krok, objeví se tady.' : 'Zkuste jiný filtr nebo hledaný text.'}
            </p>
          </div>
        ) : (
          <div className="flex flex-col gap-5">
            {groups.map((g) => (
              <section key={g.id} aria-labelledby={`tasks-${g.id}`} className="flex flex-col gap-2">
                <h2 id={`tasks-${g.id}`} className={cn('m-0 text-label font-semibold uppercase', g.id === 'late' ? 'text-warn' : 'text-muted')}>
                  {g.label} · {g.rows.length}
                </h2>
                <DataTable<Task>
                  label={`${title}: ${g.label}`}
                  columns={columns}
                  rows={g.rows}
                  getRowId={(t) => t.key}
                  rowLabel={(t) => `${t.series.lastName} ${t.series.firstName} ${t.series.code}`}
                  onOpenRow={(t) => void navigate({ to: '/series/$id', params: { id: String(t.series.id) } })}
                  rowHref={(t) => `/series/${t.series.id}`}
                  isRowLate={(t) => t.step.isLate}
                  busy={isFetching && !isLoading}
                  layout="fixed"
                  minAutoWidth={160}
                />
              </section>
            ))}
          </div>
        )}
      </CheckboxGroup>

      <CompleteTaskDialog task={completing} onClose={() => setCompleting(null)} />
      <HandoverDialog open={handover} onOpenChange={setHandover} tasks={all} initial={selectedHere} />
    </div>
  )
}

// Controls inside a row must not also open the series: the row opens on click and Enter.
function KeepRowClosed({ children }: { children: ReactNode }) {
  return (
    <span
      className="inline-flex"
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') e.stopPropagation()
      }}
    >
      {children}
    </span>
  )
}
