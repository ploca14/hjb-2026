import { useNavigate, useSearch } from '@tanstack/react-router'
import { Archive, ChevronsDownUp, ChevronsUpDown, Rows3, Table2 } from 'lucide-react'
import { startTransition, useEffect, useMemo, useRef, useState } from 'react'
import { PageHeader } from '../../components/shell/PageHeader'
import { DataTable, type TableSort } from '../../components/table/DataTable'
import { Button } from '../../components/ui/Button'
import { Pagination } from '../../components/ui/Pagination'
import { SearchField } from '../../components/ui/SearchField'
import { SegmentedControl } from '../../components/ui/SegmentedControl'
import { cn } from '../../lib/cn'
import { EmptyState, ErrorNotice } from '../admin/pageKit'
import { SeriesCourses } from '../classic/SeriesCourses'
import { useSeriesList } from '../series/queries'
import { archiveColumns, archiveRowLabel, toCourseRows, toSeriesRows, type ArchiveRow } from './columns'

/** The API's largest page; the archive is loaded whole and sorted on the client, so any column sorts across pages. */
const ALL_ROWS = 500
const PAGE_SIZE = 50
const SEARCH_DEBOUNCE_MS = 250
/** Access's archive lists the newest start first. */
const DEFAULT_SORT: TableSort = { column: 'startDate', direction: 'desc' }

type Mode = 'normal' | 'summary'
const MODES = [
  { value: 'normal' as const, label: 'Normální režim', icon: Table2 },
  { value: 'summary' as const, label: 'Souhrnný režim', icon: Rows3 },
]

type SortValue = string | number | boolean | null | undefined
const collator = new Intl.Collator('cs', { numeric: true, sensitivity: 'base' })
const isEmpty = (v: SortValue) => v === null || v === undefined || v === ''

/** Same order DataTable gives: empty values last in both directions. */
function compare(a: SortValue, b: SortValue, sign: number) {
  if (isEmpty(a) || isEmpty(b)) return isEmpty(a) === isEmpty(b) ? 0 : isEmpty(a) ? 1 : -1
  if (typeof a === 'number' && typeof b === 'number') return sign * (a - b)
  return sign * collator.compare(String(a), String(b))
}

const plural = (n: number, one: string, few: string, many: string) => `${n} ${n === 1 ? one : n >= 2 && n <= 4 ? few : many}`
const seriesCount = (n: number) => plural(n, 'série', 'série', 'sérií')
const courseRows = (n: number) => plural(n, 'řádek', 'řádky', 'řádků')

/**
 * Archiv pacientů (Access „Archiv pacientů“): archived, not deleted series, newest start first. Search by rodné číslo,
 * příjmení or jméno (?q=), Normální režim with courses unfolding under each series, or Souhrnný režim with one row per
 * course (?mode=summary). A click opens the series detail, as on Přehled sérií.
 */
export function ArchivePage() {
  const navigate = useNavigate({ from: '/archive' })
  const { q = '', mode: modeParam, p = 1 } = useSearch({ from: '/_app/archive' })
  const mode: Mode = modeParam === 'summary' ? 'summary' : 'normal'
  const summary = mode === 'summary'

  const { data, isLoading, isFetching, error } = useSeriesList({ filter: 'Archived', search: q, pageSize: ALL_ROWS, sort: 'StartDateDesc' })

  // The field updates at once; the URL (and the request) follow when typing pauses. Back/reload restore it from the URL.
  const [text, setText] = useState(q)
  const [seenQ, setSeenQ] = useState(q)
  if (q !== seenQ) {
    setSeenQ(q)
    setText(q)
  }
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  const writeSearch = (next: string) =>
    startTransition(() => void navigate({ search: (prev) => ({ ...prev, q: next.trim() || undefined, p: undefined }), replace: true }))
  const onText = (next: string) => {
    setText(next)
    clearTimeout(timer.current)
    // Clearing (the ✕ in the field) applies at once; typing waits for a pause.
    if (!next) writeSearch('')
    else timer.current = setTimeout(() => writeSearch(next), SEARCH_DEBOUNCE_MS)
  }
  const setMode = (next: Mode) =>
    startTransition(() => void navigate({ search: (prev) => ({ ...prev, mode: next === 'summary' ? 'summary' : undefined, p: undefined }), replace: true }))

  const [sort, setSort] = useState<TableSort>(DEFAULT_SORT)
  const [expanded, setExpanded] = useState<string[]>([])
  const columns = useMemo(() => archiveColumns(summary), [summary])
  const items = useMemo(() => data?.items ?? [], [data])
  const all = useMemo(() => (summary ? toCourseRows(items) : toSeriesRows(items)), [items, summary])
  const sorted = useMemo(() => {
    const value = sort && columns.find((c) => c.id === sort.column)?.sortValue
    if (!sort || !value) return all
    const sign = sort.direction === 'asc' ? 1 : -1
    return [...all].sort((a, b) => compare(value(a), value(b), sign))
  }, [all, columns, sort])

  const pageCount = Math.max(1, Math.ceil(sorted.length / PAGE_SIZE))
  const page = Math.min(p, pageCount)
  const start = (page - 1) * PAGE_SIZE
  const rows = useMemo(() => sorted.slice(start, start + PAGE_SIZE), [sorted, start])
  const top = useRef<HTMLDivElement>(null)
  const goTo = (next: number) => {
    void navigate({ search: (prev) => ({ ...prev, p: next > 1 ? next : undefined }), replace: true })
    const box = top.current
    if (box && box.getBoundingClientRect().top < 0) box.scrollIntoView({ block: 'start' })
  }

  const allOpen = !summary && rows.length > 0 && rows.every((r) => expanded.includes(r.id))
  const searching = q.trim() !== ''

  const toolbar = (
    <div className="flex h-11 items-center gap-2 border-b border-line pr-1.5 pl-3">
      <p className="m-0 min-w-0 flex-1 truncate text-caption text-muted">
        {data && data.total > data.items.length && (
          <span className="font-medium text-ink">Načteno prvních {data.items.length} z {data.total}, zužte hledání · </span>
        )}
        {summary && 'Jeden řádek na kurz; série bez kurzu má jeden řádek.'}
      </p>
      {!summary && (
        <Button
          variant="ghost"
          size="sm"
          icon={allOpen ? ChevronsDownUp : ChevronsUpDown}
          disabled={rows.length === 0}
          onClick={() => setExpanded(allOpen ? [] : rows.map((r) => r.id))}
        >
          {allOpen ? 'Sbalit kurzy' : 'Rozbalit kurzy'}
        </Button>
      )}
    </div>
  )

  return (
    <div className="flex flex-col">
      <PageHeader
        title="Archiv pacientů"
        subtitle={
          <>
            Archivované série, nejnovější zahájení nahoře
            {isFetching && !isLoading && <span aria-hidden> · obnovuji…</span>}
          </>
        }
      />
      <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-2">
        <SearchField
          label="Hledat v archivu"
          placeholder="Rodné číslo, příjmení nebo jméno…"
          value={text}
          onValueChange={onText}
          className={cn('w-80 max-sm:w-full', searching && 'border-ink')}
        />
        {/* Reserved line: the count appears without moving the switch, and stays while a new search loads. */}
        <p role="status" className="m-0 min-w-0 flex-1 text-small font-medium whitespace-nowrap text-ink tabular-nums">
          {data &&
            (searching ? `Nalezeno ${seriesCount(data.total)} v archivu` : `${seriesCount(data.total)} v archivu`) +
              (summary ? ` · ${courseRows(all.length)}` : '')}
        </p>
        <SegmentedControl label="Režim archivu" options={MODES} value={mode} onValueChange={setMode} size="sm" iconOnlyOnMobile />
      </div>
      {error && <ErrorNotice error={error} className="mb-3" />}
      <div ref={top} className="scroll-mt-4">
        <DataTable<ArchiveRow>
          key={mode}
          label={summary ? 'Archiv pacientů, souhrnný režim' : 'Archiv pacientů'}
          toolbar={toolbar}
          columns={columns}
          rows={rows}
          getRowId={(r) => r.id}
          rowLabel={archiveRowLabel}
          sort={sort}
          onSortChange={(next) => {
            setSort(next)
            if (p > 1) goTo(1)
          }}
          manualSorting
          openOnClick
          onOpenRow={(r) => void navigate({ to: '/series/$id', params: { id: String(r.s.id) }, search: { od: 'archiv' } })}
          rowHref={(r) => `/series/${r.s.id}?od=archiv`}
          renderExpanded={summary ? undefined : (r) => <SeriesCourses s={r.s} />}
          expandLabel={(_r, open) => (open ? 'Skrýt kurzy' : 'Zobrazit kurzy')}
          expanded={expanded}
          onExpandedChange={setExpanded}
          loading={isLoading}
          busy={isFetching && !isLoading}
          empty={
            <EmptyState
              icon={Archive}
              title={searching ? 'Nic jsme nenašli' : 'Archiv je prázdný'}
              hint={searching ? `Žádná archivovaná série neodpovídá „${q}“. Hledá se podle rodného čísla, příjmení a jména.` : 'Archivovanou sérii uvidíte tady.'}
            />
          }
          density="compact"
          layout="fixed"
          stickyColumns={2}
          minAutoWidth={112}
          footer={
            sorted.length > PAGE_SIZE ? (
              <Pagination
                label="Stránky archivu"
                page={page}
                total={sorted.length}
                pageSize={PAGE_SIZE}
                onPageChange={goTo}
                info={
                  <>
                    {start + 1}–{Math.min(start + PAGE_SIZE, sorted.length)} z {sorted.length}
                  </>
                }
              />
            ) : undefined
          }
        />
      </div>
    </div>
  )
}
