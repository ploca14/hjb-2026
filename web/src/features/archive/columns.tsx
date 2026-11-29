import { Check } from 'lucide-react'
import type { Schemas } from '../../app/api'
import type { DataTableColumn } from '../../components/table/DataTable'
import { formatBirthNumber, formatDate } from '../../ui/format'
import type { SeriesListItem } from '../series/queries'

type Course = Schemas['CourseDto']

/**
 * One row of Archiv pacientů. Normální režim: one row per series (course = null, its courses unfold under it).
 * Souhrnný režim: one row per course with the series columns repeated; a series without a course keeps one row.
 */
export type ArchiveRow = { id: string; s: SeriesListItem; course: Course | null }

export const toSeriesRows = (items: SeriesListItem[]): ArchiveRow[] => items.map((s) => ({ id: String(s.id), s, course: null }))

export const toCourseRows = (items: SeriesListItem[]): ArchiveRow[] =>
  items.flatMap((s): ArchiveRow[] =>
    s.courses.length === 0 ? [{ id: `${s.id}`, s, course: null }] : s.courses.map((course) => ({ id: `${s.id}-${course.id}`, s, course })),
  )

/** Staff by surname, as Access listed them; the API sends „Příjmení Jméno“. The cell's title keeps the full name. */
const surname = (name: string | null) => name?.trim().split(/\s+/)[0] ?? null

const muted = <span className="text-muted">–</span>

const dateColumn = (id: string, header: string, value: (s: SeriesListItem) => string | null): DataTableColumn<ArchiveRow> => ({
  id,
  header,
  width: 88,
  sortValue: (r) => value(r.s),
  text: (r) => formatDate(value(r.s)),
  cell: (r) => {
    const iso = value(r.s)
    return iso ? <span className="tabular-nums">{formatDate(iso)}</span> : muted
  },
})

const personColumn = (id: string, header: string, value: (s: SeriesListItem) => string | null, width = 88): DataTableColumn<ArchiveRow> => ({
  id,
  header,
  width,
  sortValue: (r) => value(r.s),
  text: (r) => value(r.s),
  cellTitle: (r) => value(r.s) ?? undefined,
  cell: (r) => surname(value(r.s)) ?? muted,
})

/** Access shows a ticked checkbox here; it keeps only the flag, not when the series was archived. */
const archivedColumn: DataTableColumn<ArchiveRow> = {
  id: 'archived',
  header: 'Archivované',
  width: 112,
  align: 'center',
  sortValue: (r) => r.s.isArchived,
  text: (r) => (r.s.isArchived ? 'archivováno' : 'ne'),
  cell: (r) =>
    r.s.isArchived ? (
      <>
        <Check size={16} aria-hidden className="inline-block text-ink" />
        <span className="sr-only">Archivováno</span>
      </>
    ) : null,
}

const SERIES_COLUMNS: DataTableColumn<ArchiveRow>[] = [
  {
    id: 'birthNumber',
    header: 'Rodné číslo',
    width: 108,
    sortValue: (r) => r.s.birthNumber,
    text: (r) => formatBirthNumber(r.s.birthNumber),
    cell: (r) => <span className="tabular-nums">{formatBirthNumber(r.s.birthNumber)}</span>,
  },
  {
    id: 'lastName',
    header: 'Příjmení',
    width: 104,
    sortValue: (r) => r.s.lastName,
    cell: (r) => <span className="font-semibold">{r.s.lastName}</span>,
  },
  { id: 'firstName', header: 'Jméno', width: 80, sortValue: (r) => r.s.firstName, cell: (r) => r.s.firstName },
  personColumn('dataDownloadedBy', 'Staženo', (s) => s.dataDownloadedByName),
  personColumn('physician', 'Plánující lékař', (s) => s.physicianName, 104),
  dateColumn('ctSimulationDate', 'Simulace', (s) => s.ctSimulationDate),
  dateColumn('startDate', 'Zahájení', (s) => s.startDate),
  dateColumn('contouringDate', 'Zakreslení', (s) => s.contouringDate),
  personColumn('planner', 'Plánuje', (s) => s.plannerName),
  archivedColumn,
]

const COURSE_COLUMNS: DataTableColumn<ArchiveRow>[] = [
  {
    id: 'course',
    header: 'Kurz',
    width: 72,
    sortValue: (r) => (r.course ? (r.course.legacyCode ?? r.course.code) : null),
    cell: (r) => (r.course ? <span className="font-semibold tabular-nums">{r.course.legacyCode ?? r.course.code}</span> : muted),
  },
  {
    id: 'technique',
    header: 'Technika',
    width: 88,
    sortValue: (r) => r.course?.techniqueName,
    cell: (r) => r.course?.techniqueName ?? muted,
  },
  {
    id: 'machine',
    header: 'Urychlovač',
    width: 96,
    sortValue: (r) => r.course?.machineName,
    cell: (r) => r.course?.machineName ?? muted,
  },
  {
    id: 'site',
    header: 'Lokalita',
    width: 140,
    sortValue: (r) => r.course?.siteName,
    cellTitle: (r) => r.course?.siteName ?? undefined,
    cell: (r) => r.course?.siteName ?? muted,
  },
]

const noteColumn: DataTableColumn<ArchiveRow> = {
  id: 'note',
  header: 'Poznámka',
  sortValue: (r) => r.s.note,
  className: 'text-muted',
  cellTitle: (r) => r.s.note ?? undefined,
  cell: (r) => r.s.note,
}

/** Access's Archiv pacientů columns; Souhrnný režim adds the course's Kurz, Technika, Urychlovač and Lokalita. */
export const archiveColumns = (summary: boolean) => (summary ? [...SERIES_COLUMNS, ...COURSE_COLUMNS, noteColumn] : [...SERIES_COLUMNS, noteColumn])

export const archiveRowLabel = (r: ArchiveRow) =>
  [`${r.s.lastName} ${r.s.firstName}`, formatBirthNumber(r.s.birthNumber), r.s.legacyCode ?? r.s.code, r.course && (r.course.legacyCode ?? r.course.code)]
    .filter(Boolean)
    .join(' · ')
