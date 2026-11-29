import { Download } from 'lucide-react'
import { useMemo, type ReactNode } from 'react'
import { PageHeader } from '../../components/shell/PageHeader'
import { DataTable, type DataTableColumn } from '../../components/table/DataTable'
import { Button } from '../../components/ui/Button'
import { SegmentedControl } from '../../components/ui/SegmentedControl'
import { ErrorBox } from '../../ui/States'
import { EmptyState } from '../admin/pageKit'
import {
  DIMENSIONS,
  downloadCsv,
  isUnset,
  plural,
  sortRows,
  useStatistics,
  useTotals,
  type Dimension,
  type StatRow,
} from './statistics'

const muted = (r: StatRow) => (isUnset(r) ? 'text-muted' : undefined)
/** Sort value: „Nezadáno“ is empty, so the table keeps it last in both directions. */
const known = (r: StatRow, v: number | string) => (isUnset(r) ? null : v)
const count = (n: number) => <span className="tabular-nums">{n.toLocaleString('cs-CZ')}</span>

function columnsFor(d: Dimension, maxActive: number): DataTableColumn<StatRow>[] {
  const overcount = d.perCourse ? ' Série s kurzy na více místech se počítá u každého z nich, součet sloupce proto může být vyšší než počet sérií.' : ''
  return [
    {
      id: 'label',
      header: d.column,
      headerHint: d.hint,
      className: 'w-full',
      sortValue: (r) => known(r, r.label),
      text: (r) => r.label,
      cellClassName: (r) => (isUnset(r) ? 'text-muted italic' : 'font-medium'),
      cell: (r) => r.label,
    },
    {
      id: 'active',
      header: 'Aktivní série',
      headerHint: `Série, které nejsou v archivu.${overcount}`,
      align: 'end',
      sortValue: (r) => known(r, r.activeSeriesCount),
      text: (r) => String(r.activeSeriesCount),
      cellClassName: muted,
      cell: (r) => (
        <span className="inline-flex items-center justify-end gap-3">
          {/* Share of the busiest named row; a plain bar, the number next to it is what is read. */}
          <span aria-hidden className="hidden h-2 w-32 overflow-hidden rounded-full bg-subtle sm:block lg:w-48">
            <span
              className={isUnset(r) ? 'block h-full rounded-full bg-line-strong' : 'block h-full rounded-full bg-info'}
              style={{ width: maxActive ? `${Math.min(1, r.activeSeriesCount / maxActive) * 100}%` : 0 }}
            />
          </span>
          <span className="w-10 text-right">{count(r.activeSeriesCount)}</span>
        </span>
      ),
    },
    {
      id: 'series',
      header: 'Série celkem',
      headerHint: `Všechny série včetně archivovaných (smazané ne).${overcount}`,
      align: 'end',
      sortValue: (r) => known(r, r.seriesCount),
      text: (r) => String(r.seriesCount),
      cellClassName: muted,
      cell: (r) => count(r.seriesCount),
    },
    {
      id: 'courses',
      header: 'Kurzy',
      headerHint: d.perCourse ? 'Kurzy s touto hodnotou, včetně kurzů archivovaných sérií.' : 'Kurzy všech sérií daného člověka, včetně archivovaných.',
      align: 'end',
      sortValue: (r) => known(r, r.courseCount),
      text: (r) => String(r.courseCount),
      cellClassName: muted,
      cell: (r) => count(r.courseCount),
    },
  ]
}

/**
 * „Aktuální stav“: series and course counts per machine, site, technique, contouring physician or planning physicist
 * over every series that is not deleted, archived or not (the operational view; the Access statistics are the other
 * views). The dimension lives in the URL (`?podle=stav&dle=`).
 */
export function CurrentState({ dimension, setDimension, switcher }: { dimension: Dimension; setDimension: (param: string) => void; switcher: ReactNode }) {
  const { data, error, isPlaceholderData } = useStatistics(dimension.groupBy)
  const totals = useTotals()
  const rows = useMemo(() => sortRows(data ?? []), [data])
  // Bars scale to the busiest named row; a large „Nezadáno“ would otherwise squash them (its bar is capped full).
  const maxActive = Math.max(0, ...rows.filter((r) => !isUnset(r)).map((r) => r.activeSeriesCount))
  const columns = useMemo(() => columnsFor(dimension, maxActive), [dimension, maxActive])

  return (
    <>
      <PageHeader
        title="Statistiky"
        subtitle={
          totals
            ? `${plural(totals.series, 'série', 'série', 'sérií')}, z toho ${plural(totals.active, 'aktivní', 'aktivní', 'aktivních')} · ${plural(totals.courses, 'kurz', 'kurzy', 'kurzů')}`
            : undefined
        }
        actions={
          <Button variant="secondary" icon={Download} disabled={!data || isPlaceholderData} onClick={() => data && downloadCsv(dimension, data)}>
            Export CSV
          </Button>
        }
      />
      {switcher}
      <div className="-m-1 mb-4 max-w-[calc(100%+0.5rem)] overflow-x-auto p-1 [scrollbar-width:none]">
        <SegmentedControl
          label="Aktuální stav podle"
          options={DIMENSIONS.map((d) => ({ value: d.param, label: d.tab }))}
          value={dimension.param}
          onValueChange={setDimension}
        />
      </div>
      <p className="m-0 mb-4 max-w-4xl text-small text-muted">
        Všechny nesmazané série bez ohledu na datum simulace; aktivní = ještě nejsou v archivu. Pro statistiku podle data simulace
        slouží Přístroje, Lokality a Plány – statistika.
      </p>
      {error ? (
        <ErrorBox error={error} />
      ) : (
        <DataTable
          label={`Statistika: ${dimension.tab}`}
          columns={columns}
          rows={rows}
          getRowId={(r) => r.id ?? 'unset'}
          rowLabel={(r) => r.label}
          defaultSort={{ column: 'active', direction: 'desc' }}
          loading={!data}
          busy={isPlaceholderData}
          empty={<EmptyState title="Žádné série" hint="Zatím není co počítat." />}
        />
      )}
    </>
  )
}
