import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Activity, ChevronLeft, ChevronRight } from 'lucide-react'
import { useState } from 'react'
import { api, unwrap, type Schemas } from '../../app/api'
import { PageHeader } from '../../components/shell/PageHeader'
import { DataTable, type DataTableColumn } from '../../components/table/DataTable'
import { Button, IconButton } from '../../components/ui/Button'
import { FilterChips } from '../../components/ui/FilterChips'
import { InfoHint } from '../../components/ui/InfoHint'
import { KpiTile } from '../../components/ui/KpiTile'
import { cn } from '../../lib/cn'
import { formatDate, formatDateShort } from '../../ui/format'
import { BlockSkeleton, Card, EmptyState, ErrorNotice } from '../admin/pageKit'

type Dashboard = Schemas['MachineDashboardDto']
type MachineRow = { machine: string; values: (number | undefined)[]; total: number }

/**
 * What each indicator counts (MachineDashboardCalculator, lane D): per machine and day from ARIA PatientActivity,
 * cancelled appointments left out. Keyed by the API's metric code; an unknown code shows just its unit.
 */
const METRIC_HINTS: Record<string, string> = {
  treatedPatients: 'Různí pacienti s ozařovací aktivitou (nový start, denní frakce, boost, SBRT/STX, TBI…) na přístroji ten den. Jednotka: pacienti.',
  operatingHours: 'Od začátku první do konce poslední ozařovací aktivity dne. Jednotka: hodiny.',
  interrupted: 'Pacienti s přerušenou léčbou (aktivita „Patient On Break“) ten den. Jednotka: pacienti.',
  stereotactic: 'Pacienti se stereotaktickým ozařováním (SBRT, STX, STX hlava). Jednotka: pacienti.',
  paediatric: 'Dětští pacienti (aktivita RT děti). Jednotka: pacienti.',
  newSetups: 'Pacienti s prvním ozářením kurzu (New Start, New Start CT), tedy nové nastavení na přístroji. Jednotka: pacienti.',
}

const weekday = ['ne', 'po', 'út', 'st', 'čt', 'pá', 'so']
const dayName = (iso: string) => weekday[new Date(iso + 'T00:00:00Z').getUTCDay()]
const shift = (iso: string, n: number) => {
  const d = new Date(iso + 'T00:00:00Z')
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}
const num = (v: number) => v.toLocaleString('cs-CZ', { maximumFractionDigits: 1 })
const cellValue = (cell: Schemas['MachineDayCellDto'] | undefined, code: string): number | undefined => {
  if (!cell) return undefined
  const rec = cell as unknown as Record<string, unknown>
  const v = rec[code] ?? rec[code.charAt(0).toLowerCase() + code.slice(1)]
  return typeof v === 'number' ? v : undefined
}

function buildRows(data: Dashboard, code: string): MachineRow[] {
  return data.machines.map((machine) => {
    const values = data.days.map((d) => cellValue(data.cells.find((c) => c.machine === machine && c.day === d), code))
    return { machine, values, total: values.reduce<number>((a, b) => a + (b ?? 0), 0) }
  })
}

/** Machines LU1–LU5 × days (centre ± 2) from PatientActivity; one indicator at a time. */
export function DashboardPage() {
  const [date, setDate] = useState<string | undefined>()
  const [metric, setMetric] = useState<string | null>(null)
  const [focus, setFocus] = useState<string | null>(null)
  const { data, isLoading, error, isFetching } = useQuery({
    queryKey: ['dashboard', date],
    queryFn: () => unwrap(api.GET('/api/dashboard/machines', { params: { query: { date } } })),
    placeholderData: keepPreviousData,
  })
  const m = data?.metrics.find((x) => x.code === metric) ?? data?.metrics[0]

  return (
    <>
      <PageHeader
        title="Provoz LU1–LU5"
        subtitle={data ? `Středový den ${dayName(data.date)} ${formatDate(data.date)} ± 2 dny${isFetching ? ' · načítám…' : ''}` : 'Ozařovny podle aktivit z ARIA'}
        actions={
          data && (
            <>
              <IconButton variant="secondary" size="sm" icon={ChevronLeft} aria-label="Předchozí den" onClick={() => setDate(shift(data.date, -1))} />
              <Button variant="secondary" size="sm" disabled={date === undefined} onClick={() => setDate(undefined)}>
                Dnes
              </Button>
              <IconButton variant="secondary" size="sm" icon={ChevronRight} aria-label="Další den" onClick={() => setDate(shift(data.date, 1))} />
            </>
          )
        }
      />
      <div className="flex flex-col gap-5">
        {error && <ErrorNotice error={error} />}
        {isLoading && <DashboardSkeleton />}
        {data && !m && <EmptyState icon={Activity} title="Žádné ukazatele" hint="Server nevrátil žádné ukazatele provozu." />}
        {data && m && (
          <>
            <FilterChips
              label="Ukazatel"
              options={data.metrics.map((x) => ({ value: x.code, label: x.displayName, hint: METRIC_HINTS[x.code] ?? `Jednotka: ${x.unit}.` }))}
              value={m.code}
              onValueChange={setMetric}
            />
            <Overview data={data} metric={m} focus={focus} onFocus={setFocus} />
            <p className="m-0 text-caption text-muted">
              Ukazatel: {m.displayName} ({m.unit}). Zdroj: PatientActivity z ARIA.
            </p>
          </>
        )}
      </div>
    </>
  )
}

function Overview({
  data,
  metric,
  focus,
  onFocus,
}: {
  data: Dashboard
  metric: Schemas['DashboardMetricDto']
  focus: string | null
  onFocus: (machine: string | null) => void
}) {
  const rows = buildRows(data, metric.code)
  const centre = data.days.indexOf(data.date)
  const max = Math.max(1, ...rows.flatMap((r) => r.values.map((v) => v ?? 0)))
  const dayTotals = data.days.map((_, i) => rows.reduce((a, r) => a + (r.values[i] ?? 0), 0))
  const dayMax = Math.max(1, ...dayTotals)
  const centreTotal = centre >= 0 ? dayTotals[centre] : 0
  const centreValues = rows.map((r) => (centre >= 0 ? r.values[centre] : undefined))
  const busiestAt = centreValues.reduce<number>((best, v, i) => ((v ?? 0) > (best < 0 ? 0 : (centreValues[best] ?? 0)) ? i : best), -1)
  const fiveDayTotal = rows.reduce((a, r) => a + r.total, 0)

  const columns: DataTableColumn<MachineRow>[] = [
    { id: 'machine', header: 'Přístroj', sortValue: (r) => r.machine, cell: (r) => <span className="font-semibold">{r.machine}</span> },
    ...data.days.map<DataTableColumn<MachineRow>>((d, i) => ({
      id: d,
      header: `${dayName(d)} ${formatDateShort(d)}`,
      align: 'center',
      sortValue: (r) => r.values[i] ?? null,
      text: (r) => (r.values[i] === undefined ? '–' : num(r.values[i]!)),
      cellClassName: () => (i === centre ? 'bg-subtle/60' : undefined),
      className: i === centre ? 'text-ink' : undefined,
      cell: (r) => <ValueBar value={r.values[i]} max={max} />,
    })),
    {
      id: 'total',
      header: 'Celkem',
      align: 'end',
      sortValue: (r) => r.total,
      text: (r) => num(r.total),
      cell: (r) => <span className="font-semibold tabular-nums">{num(r.total)}</span>,
    },
  ]

  return (
    <>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <KpiTile
          tone="brand"
          title="Všechny přístroje"
          value={num(centreTotal)}
          hint={`${metric.displayName}, ${formatDateShort(data.date)}`}
          pressed={focus === null}
          onPressedChange={() => onFocus(null)}
        />
        {rows.map((r, i) => (
          <KpiTile
            key={r.machine}
            title={r.machine}
            value={centreValues[i] === undefined ? '–' : num(centreValues[i]!)}
            hint={`${num(r.total)} za 5 dní`}
            pressed={focus === r.machine}
            onPressedChange={(p) => onFocus(p ? r.machine : null)}
          />
        ))}
      </div>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_20rem]">
        <DataTable
          label={`${metric.displayName} podle přístroje a dne`}
          columns={columns}
          rows={rows}
          getRowId={(r) => r.machine}
          rowLabel={(r) => r.machine}
          selectable
          selectedId={focus}
          onSelectedChange={(id) => onFocus(id)}
          className="self-start"
        />

        <Card title="Součet všech přístrojů">
          <div className="flex h-40 items-end gap-3" role="img" aria-label={data.days.map((d, i) => `${formatDateShort(d)} ${num(dayTotals[i])}`).join(', ')}>
            {data.days.map((d, i) => (
              <div key={d} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1.5">
                <span className={cn('text-caption tabular-nums', i === centre ? 'font-semibold text-ink' : 'text-muted')}>{num(dayTotals[i])}</span>
                <span
                  className={cn(
                    'w-full max-w-10 rounded-t-sm transition-[height] duration-300 ease-out motion-reduce:transition-none',
                    i === centre ? 'bg-ink' : 'bg-line-strong',
                  )}
                  style={{ height: `${Math.max(2, (dayTotals[i] / dayMax) * 100)}%` }}
                />
              </div>
            ))}
          </div>
          <div className="mt-2 flex gap-3 border-t border-line pt-2">
            {data.days.map((d, i) => (
              <span key={d} className={cn('min-w-0 flex-1 text-center text-caption', i === centre ? 'font-semibold text-ink' : 'text-muted')}>
                {dayName(d)}
                <br />
                {formatDateShort(d)}
              </span>
            ))}
          </div>
          <dl className="m-0 mt-5 grid grid-cols-2 gap-x-4 gap-y-3">
            <Stat label="Za 5 dní" value={num(fiveDayTotal)} />
            <Stat
              label="Průměr na přístroj"
              value={num(rows.length ? centreTotal / rows.length : 0)}
              hint="Součet všech přístrojů za středový den děleno počtem přístrojů."
            />
            <Stat label="Nejvíc" value={busiestAt >= 0 ? rows[busiestAt].machine : '–'} />
            <Stat label="Jednotka" value={metric.unit} />
          </dl>
        </Card>
      </div>
    </>
  )
}

function ValueBar({ value, max }: { value: number | undefined; max: number }) {
  if (value === undefined) return <span className="text-muted">–</span>
  return (
    <div className="flex flex-col items-center gap-1 py-1">
      <span className={cn('text-body font-semibold tabular-nums', value === 0 && 'text-muted')}>{num(value)}</span>
      <span className="block h-1.5 w-16 overflow-hidden rounded-full bg-subtle">
        <span
          className="block h-full rounded-full bg-info transition-[width] duration-300 ease-out motion-reduce:transition-none"
          style={{ width: `${(value / max) * 100}%` }}
        />
      </span>
    </div>
  )
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="min-w-0">
      <dt className="flex items-center gap-1 text-caption text-muted">
        {label}
        {hint && <InfoHint label={label}>{hint}</InfoHint>}
      </dt>
      <dd className="m-0 truncate text-h3 font-semibold tabular-nums">{value}</dd>
    </div>
  )
}

function DashboardSkeleton() {
  return (
    <>
      <BlockSkeleton className="h-8 w-96 max-w-full" />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {Array.from({ length: 6 }, (_, i) => (
          <BlockSkeleton key={i} className="h-28" />
        ))}
      </div>
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_20rem]">
        <BlockSkeleton className="h-72" />
        <BlockSkeleton className="h-72" />
      </div>
    </>
  )
}
