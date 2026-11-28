import { useState } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { Button } from '@ui-sdk/react/button'
import { Check, ChevronsDownUp, ChevronsUpDown, Download, LoaderCircle } from 'lucide-react'
import { api } from '../../app/api'
import { Avatar } from '../../components/ui/Avatar'
import { Pill } from '../../components/ui/Pill'
import { StepStrip } from '../../components/ui/StepStrip'
import { DataTable, type DataTableColumn } from '../../components/table/DataTable'
import { cn } from '../../lib/cn'
import { formatDate } from '../../ui/format'
import { PageHeader } from '../../ui/PageHeader'
import { Empty, ErrorBox, Loading } from '../../ui/States'
import { errorText } from '../../ui/errors'
import { FilterBar } from '../series/filters'
import { useSeriesFilters } from '../series/useSeriesFilters'
import { useSeriesList, type SeriesListItem } from '../series/queries'
import { ViewSwitch } from '../series/ViewSwitch'

const buttonClass =
  'inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md px-3 text-small font-medium outline-none transition-[background-color,transform] duration-150 ease-(--ease-out) focus-visible:ring-2 focus-visible:ring-ink focus-visible:ring-offset-2 active:scale-[0.98] data-pending:cursor-default data-pending:opacity-60 motion-reduce:transition-none'

function Person({ name }: { name: string | null }) {
  if (!name) return null
  return (
    <span className="inline-flex items-center gap-2">
      <Avatar name={name} />
      {name}
    </span>
  )
}

function Missing({ children }: { children: string }) {
  return <Pill tone="caution">{children}</Pill>
}

const columns: DataTableColumn<SeriesListItem>[] = [
  {
    id: 'birthNumber',
    header: 'RČ',
    sortValue: (s) => s.birthNumber,
    cell: (s) => <span className="tabular-nums">{s.birthNumber}</span>,
  },
  {
    id: 'lastName',
    header: 'Příjmení',
    sortValue: (s) => s.lastName,
    cell: (s) => <span className="font-medium">{s.lastName}</span>,
  },
  { id: 'firstName', header: 'Jméno', sortValue: (s) => s.firstName, cell: (s) => s.firstName },
  {
    id: 'steps',
    header: 'Kroky',
    text: (s) =>
      [
        s.currentStep ? `aktuální ${s.steps.find((x) => x.step === s.currentStep)?.shortCode ?? s.currentStep}` : '',
        s.highlights.hasOverdueStep ? 'po termínu' : '',
      ]
        .filter(Boolean)
        .join(', '),
    sortValue: (s) => (s.highlights.hasOverdueStep ? 0 : 1),
    cell: (s) => (
      <span className="inline-flex items-center gap-2">
        <StepStrip steps={s.steps} size="sm" />
        {s.highlights.hasOverdueStep && <Pill tone="warn">Po termínu</Pill>}
      </span>
    ),
  },
  {
    id: 'dataDownloadedBy',
    header: 'Staženo',
    sortValue: (s) => s.dataDownloadedByName,
    cell: (s) => s.dataDownloadedByName,
  },
  { id: 'physician', header: 'Lékař', sortValue: (s) => s.physicianName, cell: (s) => <Person name={s.physicianName} /> },
  {
    id: 'recordAndVerifyDate',
    header: 'OVS',
    sortValue: (s) => s.recordAndVerifyDate,
    text: (s) => formatDate(s.recordAndVerifyDate),
    cell: (s) => <span className="tabular-nums">{formatDate(s.recordAndVerifyDate)}</span>,
  },
  {
    id: 'startDate',
    header: 'Zahájení',
    sortValue: (s) => s.startDate,
    text: (s) => formatDate(s.startDate),
    cell: (s) => <span className="tabular-nums">{formatDate(s.startDate)}</span>,
  },
  {
    id: 'contouringDate',
    header: 'Zakreslení',
    sortValue: (s) => s.contouringDate,
    text: (s) => (s.highlights.missingContouringDate ? 'chybí' : formatDate(s.contouringDate)),
    cellTitle: (s) => (s.highlights.missingContouringDate ? 'Chybí datum zakreslení' : undefined),
    cell: (s) =>
      s.highlights.missingContouringDate ? <Missing>Chybí</Missing> : <span className="tabular-nums">{formatDate(s.contouringDate)}</span>,
  },
  {
    id: 'planner',
    header: 'Plánuje',
    sortValue: (s) => s.plannerName,
    text: (s) => (s.highlights.missingPlanner ? 'chybí' : s.plannerName),
    cellTitle: (s) => (s.highlights.missingPlanner ? 'Chybí plánující' : undefined),
    cell: (s) => (s.highlights.missingPlanner ? <Missing>Chybí</Missing> : <Person name={s.plannerName} />),
  },
  {
    id: 'archived',
    header: 'Archiv',
    align: 'center',
    sortValue: (s) => s.isArchived,
    text: (s) => (s.isArchived ? 'archivováno' : null),
    cell: (s) =>
      s.isArchived ? (
        <>
          <Check size={16} aria-hidden className="inline-block text-ink" />
          <span className="sr-only">Archivováno</span>
        </>
      ) : null,
  },
  {
    id: 'note',
    header: 'Poznámka',
    text: (s) => s.note,
    className: 'max-w-64 truncate text-muted',
    cellTitle: (s) => s.note ?? undefined,
    cell: (s) => s.note,
  },
]

function Courses({ s }: { s: SeriesListItem }) {
  if (s.courses.length === 0) return <span className="text-small text-muted">Série {s.code} nemá kurz.</span>
  return (
    <table className="border-separate border-spacing-0 text-caption">
      <thead>
        <tr>
          {['Kurz', 'Lokalita', 'Technika', 'Přístroj', 'Naplánováno', 'Ověřeno'].map((h) => (
            <th key={h} className="px-2 py-1 text-left text-label font-semibold text-muted uppercase">
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {s.courses.map((c) => (
          <tr key={c.id}>
            <td className="px-2 py-1 font-semibold">{c.legacyCode ?? c.code}</td>
            <td className="px-2 py-1">{c.siteName}</td>
            <td className="px-2 py-1">{c.techniqueName}</td>
            <td className="px-2 py-1">{c.machineName}</td>
            <td className="px-2 py-1">{c.isPlanned ? <Pill tone="ok">Ano</Pill> : <span className="text-muted">ne</span>}</td>
            <td className="px-2 py-1">{c.isVerified ? <Pill tone="ok">Ano</Pill> : <span className="text-muted">ne</span>}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

const rowId = (s: SeriesListItem) => s.id
const rowLabel = (s: SeriesListItem) => `${s.lastName} ${s.firstName} · ${s.birthNumber} · ${s.legacyCode ?? s.code}`

/** Read-only grid laid out like the Access main screen ("Plánování radioterapie"). */
export function ClassicTablePage() {
  const navigate = useNavigate()
  const { filter, machineId, search } = useSeriesFilters()
  const { data, isLoading, error } = useSeriesList({ filter, machineId, search, pageSize: 500, sort: 'LastName' })
  const [expanded, setExpanded] = useState<string[]>([])
  const [exporting, setExporting] = useState(false)
  const [exportError, setExportError] = useState<string | null>(null)
  const allOpen = !!data && data.items.length > 0 && data.items.every((s) => expanded.includes(String(s.id)))

  const exportCsv = async () => {
    setExporting(true)
    setExportError(null)
    try {
      const { data: blob, response } = await api.GET('/api/series/export.csv', {
        params: { query: { filter, machineId, search: search || undefined, sort: 'LastName' } },
        parseAs: 'blob',
      })
      if (!response.ok || !blob) throw new Error(response.status === 501 ? 'Export na serveru zatím není hotový (501).' : `Export selhal (${response.status}).`)
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `serie-${new Date().toISOString().slice(0, 10)}.csv`
      a.click()
      URL.revokeObjectURL(url)
    } catch (e) {
      setExportError(errorText(e))
    } finally {
      setExporting(false)
    }
  }

  return (
    <div>
      <PageHeader
        title="Klasická tabulka"
        subtitle={data ? `${data.total} sérií · jen pro čtení, jako v Accessu` : undefined}
        actions={<ViewSwitch current="classic" />}
      />
      <FilterBar>
        <Button
          className={cn(buttonClass, 'border border-line-strong bg-surface text-ink hover:bg-subtle')}
          onClick={() => setExpanded(allOpen ? [] : (data?.items ?? []).map((s) => String(s.id)))}
        >
          {allOpen ? <ChevronsDownUp size={16} aria-hidden /> : <ChevronsUpDown size={16} aria-hidden />}
          {allOpen ? 'Sbalit kurzy' : 'Rozbalit kurzy'}
        </Button>
        <Button className={cn(buttonClass, 'border-0 bg-action text-on-strong hover:bg-action-hover')} onClick={exportCsv}>
          {exporting ? <LoaderCircle size={16} aria-hidden className="animate-spin motion-reduce:animate-none" /> : <Download size={16} aria-hidden />}
          {exporting ? 'Exportuji…' : 'Export do Excelu'}
        </Button>
      </FilterBar>
      {exportError && (
        <div className="mb-2">
          <ErrorBox error={new Error(exportError)} />
        </div>
      )}
      {error && <ErrorBox error={error} />}
      {isLoading && <Loading />}
      {data && (
        <DataTable
          label="Klasická tabulka sérií"
          columns={columns}
          rows={data.items}
          getRowId={rowId}
          rowLabel={rowLabel}
          defaultSort={{ column: 'lastName', direction: 'asc' }}
          onOpenRow={(s) => void navigate({ to: '/series/$id', params: { id: String(s.id) } })}
          renderExpanded={(s) => <Courses s={s} />}
          expandLabel={(_s, open) => (open ? 'Skrýt kurzy' : 'Zobrazit kurzy')}
          expanded={expanded}
          onExpandedChange={setExpanded}
          isRowLate={(s) => s.highlights.hasOverdueStep}
          empty={<Empty>Žádné série neodpovídají filtru.</Empty>}
          maxHeight="calc(100vh - 14rem)"
          tableClassName="min-w-[72rem]"
        />
      )}
      <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-caption text-muted">
        <span className="inline-flex items-center gap-1.5">
          <span aria-hidden className="h-3 w-[3px] rounded-full bg-warn" /> série s krokem po termínu
        </span>
        <span>„Chybí“ = chybí datum zakreslení / plánující</span>
        <span>klik nebo Enter na řádku otevře detail · šipky se pohybují po buňkách</span>
      </p>
    </div>
  )
}
