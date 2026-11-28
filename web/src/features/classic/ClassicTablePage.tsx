import { Fragment, useState } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { api } from '../../app/api'
import { Button } from '../../ui/Button'
import { formatDate } from '../../ui/format'
import { PageHeader } from '../../ui/PageHeader'
import { Empty, ErrorBox, Loading } from '../../ui/States'
import { errorText } from '../../ui/errors'
import { FilterBar } from '../series/filters'
import { useSeriesFilters } from '../series/useSeriesFilters'
import { useSeriesList, type SeriesListItem } from '../series/queries'
import { ViewSwitch } from '../series/ViewSwitch'

/** Read-only grid laid out like the Access main screen ("Plánování radioterapie"). */
export function ClassicTablePage() {
  const { filter, machineId, search } = useSeriesFilters()
  const { data, isLoading, error } = useSeriesList({ filter, machineId, search, pageSize: 500, sort: 'LastName' })
  const [expanded, setExpanded] = useState<Set<number>>(new Set())
  const [allOpen, setAllOpen] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [exportError, setExportError] = useState<string | null>(null)

  const toggle = (id: number) =>
    setExpanded((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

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
        <Button variant="secondary" className="px-3 py-1.5" onClick={() => setAllOpen(!allOpen)}>
          {allOpen ? 'Sbalit kurzy' : 'Rozbalit kurzy'}
        </Button>
        <Button className="px-3 py-1.5" onClick={exportCsv} disabled={exporting}>
          {exporting ? 'Exportuji…' : 'Export do Excelu'}
        </Button>
      </FilterBar>
      {exportError && <div className="mb-2"><ErrorBox error={new Error(exportError)} /></div>}
      {error && <ErrorBox error={error} />}
      {isLoading && <Loading />}
      {data && (
        <div className="overflow-auto rounded border border-line bg-white" style={{ maxHeight: 'calc(100vh - 13rem)' }}>
          <table className="w-full min-w-[64rem] border-collapse text-[13px] leading-tight">
            <thead className="sticky top-0 z-10 bg-canvas text-left">
              <tr>
                <Th className="w-7" />
                <Th>RČ</Th>
                <Th>Příjmení</Th>
                <Th>Jméno</Th>
                <Th>Staženo</Th>
                <Th>Lékař</Th>
                <Th>OVS</Th>
                <Th>Zahájení</Th>
                <Th>Zakreslení</Th>
                <Th>Plánuje</Th>
                <Th className="text-center">Archiv</Th>
                <Th>Poznámka</Th>
              </tr>
            </thead>
            <tbody>
              {data.items.length === 0 && (
                <tr>
                  <td colSpan={12}>
                    <Empty>Žádné série neodpovídají filtru.</Empty>
                  </td>
                </tr>
              )}
              {data.items.map((s) => (
                <Row key={s.id} s={s} open={allOpen || expanded.has(s.id)} onToggle={() => toggle(s.id)} />
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="mt-2 text-xs text-muted">
        <span className="mr-1 inline-block h-3 w-3 rounded-sm border border-warn/40 bg-warn-bg align-middle" /> chybí datum zakreslení / chybí plánující
        · tučně = série s krokem po termínu · klik na řádek otevře detail
      </p>
    </div>
  )
}

function Th({ children, className = '' }: { children?: React.ReactNode; className?: string }) {
  return <th className={`border border-line px-1.5 py-1 font-bold whitespace-nowrap ${className}`}>{children}</th>
}

function Td({ children, className = '', title }: { children?: React.ReactNode; className?: string; title?: string }) {
  return (
    <td title={title} className={`border border-line px-1.5 py-0.5 whitespace-nowrap ${className}`}>
      {children}
    </td>
  )
}

function Row({ s, open, onToggle }: { s: SeriesListItem; open: boolean; onToggle: () => void }) {
  const navigate = useNavigate()
  const hl = s.highlights
  return (
    <Fragment>
      <tr
        className={`cursor-pointer hover:bg-action/5 ${hl.hasOverdueStep ? 'font-bold' : ''}`}
        onClick={() => navigate({ to: '/series/$id', params: { id: String(s.id) } })}
      >
        <Td className="text-center">
          <button
            type="button"
            aria-expanded={open}
            aria-label={open ? 'Sbalit kurzy' : 'Rozbalit kurzy'}
            className="h-4 w-4 rounded-sm border border-line bg-white text-[11px] leading-none text-muted hover:border-action"
            onClick={(e) => {
              e.stopPropagation()
              onToggle()
            }}
          >
            {open ? '−' : '+'}
          </button>
        </Td>
        <Td className="tabular-nums">{s.birthNumber}</Td>
        <Td>{s.lastName}</Td>
        <Td>{s.firstName}</Td>
        <Td>{s.dataDownloadedByName}</Td>
        <Td>{s.physicianName}</Td>
        <Td className="tabular-nums">{formatDate(s.recordAndVerifyDate)}</Td>
        <Td className="tabular-nums">{formatDate(s.startDate)}</Td>
        <Td className={`tabular-nums ${hl.missingContouringDate ? 'bg-warn-bg' : ''}`} title={hl.missingContouringDate ? 'Chybí datum zakreslení' : undefined}>
          {formatDate(s.contouringDate)}
        </Td>
        <Td className={hl.missingPlanner ? 'bg-warn-bg' : ''} title={hl.missingPlanner ? 'Chybí plánující' : undefined}>
          {s.plannerName}
        </Td>
        <Td className="text-center">
          <input type="checkbox" checked={s.isArchived} readOnly tabIndex={-1} aria-label="Archivováno" className="pointer-events-none" />
        </Td>
        <Td className="max-w-64 truncate font-normal" title={s.note ?? undefined}>
          {s.note}
        </Td>
      </tr>
      {open && (
        <tr className="bg-canvas">
          <td className="border border-line" />
          <td colSpan={11} className="border border-line px-2 py-1.5">
            {s.courses.length === 0 ? (
              <span className="text-muted">Série {s.code} nemá kurz.</span>
            ) : (
              <table className="border-collapse text-[12px]">
                <thead className="bg-white text-left">
                  <tr>
                    {['Kurz', 'Lokalita', 'Technika', 'Přístroj', 'Naplánováno', 'Ověřeno'].map((h) => (
                      <th key={h} className="border border-line px-1.5 py-0.5 font-bold">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {s.courses.map((c) => (
                    <tr key={c.id} className="bg-white">
                      <td className="border border-line px-1.5 py-0.5 font-bold">{c.legacyCode ?? c.code}</td>
                      <td className="border border-line px-1.5 py-0.5">{c.siteName}</td>
                      <td className="border border-line px-1.5 py-0.5">{c.techniqueName}</td>
                      <td className="border border-line px-1.5 py-0.5">{c.machineName}</td>
                      <td className="border border-line px-1.5 py-0.5 text-center">
                        <input type="checkbox" checked={c.isPlanned} readOnly tabIndex={-1} aria-label="Naplánováno" className="pointer-events-none" />
                      </td>
                      <td className="border border-line px-1.5 py-0.5 text-center">
                        <input type="checkbox" checked={c.isVerified} readOnly tabIndex={-1} aria-label="Ověřeno" className="pointer-events-none" />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </td>
        </tr>
      )}
    </Fragment>
  )
}
