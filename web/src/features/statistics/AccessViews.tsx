import { Download } from 'lucide-react'
import { useMemo, type ReactNode } from 'react'
import { PageHeader } from '../../components/shell/PageHeader'
import { DataTable, type DataTableColumn } from '../../components/table/DataTable'
import { Button } from '../../components/ui/Button'
import { SegmentedControl } from '../../components/ui/SegmentedControl'
import { Select } from '../../components/ui/Select'
import { ErrorBox } from '../../ui/States'
import { EmptyState } from '../admin/pageKit'
import { BarChart } from './BarChart'
import { lineClass, lineOf, matrixColumns, type Line } from './matrix'
import {
  ALL_YEARS,
  downloadCsvLines,
  matrixHeader,
  matrixValues,
  monthName,
  PEOPLE,
  PERIODS,
  plural,
  scopeNote,
  useCourseStatistics,
  usePlanStatistics,
  type MatrixRow,
  type Scope,
} from './statistics'

const kurzu = (n: number) => plural(n, 'kurz', 'kurzy', 'kurzů')
const yearText = (scope: Scope) => (scope.year ? `v roce ${scope.year}` : 'za všechny roky')

/** The page header with the CSV export, the view switch and the view's own filters. */
function Frame({
  subtitle,
  onExport,
  switcher,
  filters,
  scope,
  children,
}: {
  subtitle?: string
  onExport?: () => void
  switcher: ReactNode
  filters: ReactNode
  scope: Scope | undefined
  children: ReactNode
}) {
  const note = scope ? scopeNote(scope) : ''
  return (
    <>
      <PageHeader
        title="Statistiky"
        subtitle={subtitle}
        actions={
          <Button variant="secondary" icon={Download} disabled={!onExport} onClick={onExport}>
            Export CSV
          </Button>
        }
      />
      {switcher}
      <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-2">{filters}</div>
      <p className="m-0 mb-4 max-w-4xl text-small text-muted">
        Ve statistice je rozhodující datum simulace, podle kterého se série rozřazují do jednotlivých měsíců a roků. Počítají se
        jen archivované, nesmazané série s datem simulace, každý kurz (plán) podle své techniky; série bez kurzu jednou jako
        „Nevyplněno“. {note}
      </p>
      {children}
    </>
  )
}

/** Year picker: the years with data, the counted year, optionally „Všechny roky“. */
function YearSelect({ scope, rok, onChange, allowAll }: { scope: Scope | undefined; rok: string; onChange: (rok: string) => void; allowAll: boolean }) {
  const years = [...new Set([...(scope?.years ?? []), ...(scope?.year ? [scope.year] : []), ...(/^\d{4}$/.test(rok) ? [Number(rok)] : [])])].sort((a, b) => b - a)
  const options = [...(allowAll ? [{ value: ALL_YEARS, label: 'Všechny roky' }] : []), ...years.map((y) => ({ value: String(y), label: String(y) }))]
  const value = rok || (scope ? (scope.year ? String(scope.year) : ALL_YEARS) : null)
  return (
    <Select label="Rok simulace" prefix="Rok" options={options} value={value} placeholder="…" onValueChange={(v) => v && onChange(v)} className="min-w-40" />
  )
}

const MACHINE_COLUMN = { header: 'Přístroj', hint: 'Ozařovací přístroj kurzu. „Nezadáno“ = kurz bez přístroje nebo série bez kurzu.', width: 160 }
const SITE_COLUMN = { header: 'Lokalita', hint: 'Lokalita kurzu. „Nezadáno“ = kurz bez lokality nebo série bez kurzu.', width: 200 }

/** „Přístroje“ (accelerator × technique) and „Lokality“ (per site), each with a bar chart of plans. */
export function CourseStatistics({
  by,
  rok,
  setRok,
  switcher,
}: {
  by: 'Machine' | 'Site'
  rok: string
  setRok: (rok: string) => void
  switcher: ReactNode
}) {
  // Computed in the browser from the archived series, which load once: switching the year or view is instant.
  const { data, error } = useCourseStatistics(by, rok)
  const machine = by === 'Machine'
  const first = machine ? MACHINE_COLUMN : SITE_COLUMN

  const lines = useMemo<Line[]>(() => {
    if (!data || data.total.total === 0) return []
    return [...data.rows.map((r) => lineOf(`r${r.id ?? 'unset'}`, 'row', r)), lineOf('total', 'grand', data.total, 'Celkem')]
  }, [data])
  const columns = useMemo<DataTableColumn<Line>[]>(() => {
    if (machine) return matrixColumns(MACHINE_COLUMN, data?.techniques ?? [], true)
    const total = data?.total.total ?? 0
    return [
      matrixColumns(SITE_COLUMN, [], true)[0]!,
      {
        id: 'plans',
        header: 'Kurzy',
        headerHint: 'Kurzy (plány) s touto lokalitou; série bez kurzu se počítá jednou jako „Nezadáno“.',
        align: 'end',
        sortValue: (l) => (l.kind === 'row' && !l.unset ? l.values!.at(-1) : null),
        text: (l) => String(l.values?.at(-1) ?? ''),
        cellClassName: (l) => (l.kind === 'row' ? (l.unset ? 'text-muted' : undefined) : 'font-semibold'),
        cell: (l) => <span className="tabular-nums">{(l.values?.at(-1) ?? 0).toLocaleString('cs-CZ')}</span>,
      },
      {
        id: 'share',
        header: 'Podíl',
        align: 'end',
        text: (l) => (total ? `${Math.round(((l.values?.at(-1) ?? 0) / total) * 100)} %` : ''),
        cellClassName: () => 'text-muted',
        cell: (l) => <span className="tabular-nums">{total ? `${Math.round(((l.values?.at(-1) ?? 0) / total) * 100)} %` : ''}</span>,
      },
    ]
  }, [machine, data])

  const exportCsv = () => {
    if (!data) return
    const header = machine ? [first.header, ...matrixHeader(data.techniques)] : [first.header, 'Kurzy']
    const value = (r: MatrixRow) => (machine ? matrixValues(r) : [r.total])
    downloadCsvLines(`statistiky-${machine ? 'pristroje' : 'lokality'}-${data.scope.year ?? 'vse'}.csv`, [
      header,
      ...data.rows.map((r) => [r.label, ...value(r)]),
      ['Celkem', ...value(data.total)],
    ])
  }

  const subtitle = data
    ? `${plural(data.scope.seriesCount, 'archivovaná série', 'archivované série', 'archivovaných sérií')} ${yearText(data.scope)} · ${kurzu(data.total.total)}`
    : undefined

  const table = (
    <DataTable
      label={machine ? 'Statistika přístrojů podle technik' : 'Statistika lokalit'}
      columns={columns}
      rows={lines}
      getRowId={(l) => l.key}
      rowLabel={(l) => l.label}
      rowClassName={lineClass}
      stickyColumns={1}
      loading={!data}
      empty={
        <EmptyState
          title={data?.scope.year ? `Žádné archivované série se simulací v roce ${data.scope.year}` : 'Žádné archivované série s datem simulace'}
          hint="Statistika počítá jen archivované série s vyplněným datem simulace. Zkuste jiný rok nebo všechny roky."
        />
      }
    />
  )
  const chart =
    data && lines.length > 0 ? (
      <BarChart
        title={machine ? 'Kurzy podle přístroje' : 'Kurzy podle lokality'}
        unit={kurzu}
        bars={data.rows.map((r) => ({ id: String(r.id ?? 'unset'), label: r.label, value: r.total, unset: r.id === null }))}
      />
    ) : null

  return (
    <Frame
      subtitle={subtitle}
      onExport={data ? exportCsv : undefined}
      switcher={switcher}
      scope={data?.scope}
      filters={<YearSelect scope={data?.scope} rok={rok} onChange={setRok} allowAll />}
    >
      {error ? (
        <ErrorBox error={error} />
      ) : machine ? (
        <div className="flex flex-col gap-4">
          {chart}
          {table}
        </div>
      ) : (
        <div className="grid items-start gap-4 lg:grid-cols-2">
          {table}
          {chart}
        </div>
      )}
    </Frame>
  )
}

/** „Plány – statistika“: physicists or physicians × technique, a section per month of a year or per year. */
export function PlanStatistics({
  people,
  setPeople,
  period,
  setPeriod,
  rok,
  setRok,
  switcher,
}: {
  people: 'fyzici' | 'lekari'
  setPeople: (p: 'fyzici' | 'lekari') => void
  period: 'mesic' | 'rok'
  setPeriod: (p: 'mesic' | 'rok') => void
  rok: string
  setRok: (rok: string) => void
  switcher: ReactNode
}) {
  const who = PEOPLE.find((p) => p.value === people)!
  const per = PERIODS.find((p) => p.value === period)!
  const { data, error } = usePlanStatistics(who.people, per.period, rok === ALL_YEARS ? '' : rok)
  const monthly = per.period === 'Month'

  const lines = useMemo<Line[]>(() => {
    if (!data || data.total.total === 0) return []
    const groupMonthly = data.period === 'Month'
    const out: Line[] = []
    for (const g of data.groups) {
      const name = groupMonthly && g.month ? monthName(g.month, g.year) : `Rok ${g.year}`
      out.push({ key: `g${g.key}`, kind: 'group', label: name[0]!.toUpperCase() + name.slice(1), values: null, unset: false })
      for (const r of g.rows) out.push(lineOf(`${g.key}-${r.id ?? 'unset'}`, 'row', r))
      out.push(lineOf(`t${g.key}`, 'total', g.total, groupMonthly ? 'Celkem za měsíc' : `Celkem za rok ${g.year}`))
    }
    out.push(lineOf('grand', 'grand', data.total, groupMonthly ? `Celkem za rok ${data.scope.year}` : 'Celkem'))
    return out
  }, [data])
  const columns = useMemo(
    () =>
      matrixColumns(
        { header: who.column, hint: people === 'fyzici' ? 'Fyzik, který sérii plánuje (krok Plánování).' : 'Lékař, který sérii konturuje (krok Konturace).', width: 200 },
        data?.techniques ?? [],
        false,
      ),
    [who.column, people, data?.techniques],
  )

  const exportCsv = () => {
    if (!data) return
    const monthlyData = data.period === 'Month'
    downloadCsvLines(`statistiky-plany-${people}-${monthlyData ? data.scope.year : 'roky'}.csv`, [
      ['Období', who.column, ...matrixHeader(data.techniques)],
      ...data.groups.flatMap((g) => [
        ...g.rows.map((r) => [g.key, r.label, ...matrixValues(r)]),
        [g.key, monthlyData ? 'Celkem za měsíc' : 'Celkem za rok', ...matrixValues(g.total)],
      ]),
      [monthlyData ? String(data.scope.year) : '', monthlyData ? 'Celkem za rok' : 'Celkem', ...matrixValues(data.total)],
    ])
  }

  const subtitle = data
    ? `${plural(data.scope.seriesCount, 'archivovaná série', 'archivované série', 'archivovaných sérií')} ${yearText(data.scope)} · ${plural(data.total.total, 'plán', 'plány', 'plánů')}`
    : undefined

  return (
    <Frame
      subtitle={subtitle}
      onExport={data ? exportCsv : undefined}
      switcher={switcher}
      scope={data?.scope}
      filters={
        <>
          <SegmentedControl
            label="Lidé"
            options={PEOPLE.map((p) => ({ value: p.value, label: p.label }))}
            value={people}
            onValueChange={setPeople}
          />
          <SegmentedControl
            label="Období"
            options={PERIODS.map((p) => ({ value: p.value, label: p.label }))}
            value={period}
            onValueChange={setPeriod}
          />
          {monthly ? <YearSelect scope={data?.scope} rok={rok === ALL_YEARS ? '' : rok} onChange={setRok} allowAll={false} /> : null}
        </>
      }
    >
      {error ? (
        <ErrorBox error={error} />
      ) : (
        <DataTable
          label={`Plány – statistika: ${who.label.toLowerCase()} po ${monthly ? 'měsících' : 'letech'}`}
          columns={columns}
          rows={lines}
          getRowId={(l) => l.key}
          rowLabel={(l) => l.label}
          rowClassName={lineClass}
          stickyColumns={1}
          loading={!data}
          empty={
            <EmptyState
              title={monthly ? `Žádné archivované série se simulací v roce ${data?.scope.year ?? ''}` : 'Žádné archivované série s datem simulace'}
              hint={monthly ? 'Zkuste jiný rok nebo přepněte na Rok.' : undefined}
            />
          }
        />
      )}
    </Frame>
  )
}
