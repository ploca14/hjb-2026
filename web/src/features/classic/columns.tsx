import { Check } from 'lucide-react'
import type { DataTableColumn } from '../../components/table/DataTable'
import { Pill } from '../../components/ui/Pill'
import { StepStrip } from '../../components/ui/StepStrip'
import { qaStripProps } from '../series/qa'
import { formatBirthNumber, formatDate, formatDateShort, relativeDays } from '../../ui/format'
import type { SeriesListItem } from '../series/queries'
import { Person, SkeletonPerson, SkeletonSteps } from './cells'

export type SeriesColumn = DataTableColumn<SeriesListItem> & {
  /** Shown until the user hides it in „Sloupce“. Off-by-default columns don't fit 1280 px next to the sidebar. */
  defaultVisible: boolean
  /** Can't be hidden (the row has to stay recognisable). */
  locked?: boolean
  /** What a non-obvious header means, for an InfoHint or tooltip next to it (Access users know the short names). */
  headerHint?: string
}

const missingContouring = (
  <Pill tone="caution" hint="Série nemá datum zakreslení, takže nejde spočítat termín konturace ani plánování. Doplňte ho v detailu série.">
    Chybí
  </Pill>
)
const missingPlanner = (
  <Pill tone="caution" hint="Datum zakreslení je zadané, ale plánování nemá přiřazeného fyzika. Přiřaďte ho v detailu série.">
    Chybí
  </Pill>
)

const dateCell = (iso: string | null) =>
  iso ? <span className="tabular-nums">{formatDateShort(iso)}</span> : <span className="text-muted">–</span>

const STEP_ORDER = ['CtSimulation', 'DataDownload', 'Contouring', 'Planning', 'Verification', 'RecordAndVerify', 'Start']

/**
 * The Access main screen's columns (RČ, Příjmení, Jméno, Staženo, Lékař, OVS, Zahájení, Zakreslení, Plánuje,
 * Archiv, Poznámka) plus the step strip from Přehled, all shown by default; staff by surname (full name in the title).
 * Widths add up to 1024 px (+ Poznámka): from about 1500 px everything fits; narrower, the last columns scroll inside the card.
 */
export const SERIES_COLUMNS: SeriesColumn[] = [
  {
    id: 'birthNumber',
    header: 'RČ',
    width: 108,
    locked: true,
    defaultVisible: true,
    sortValue: (s) => s.birthNumber,
    text: (s) => formatBirthNumber(s.birthNumber),
    cell: (s) => <span className="tabular-nums">{formatBirthNumber(s.birthNumber)}</span>,
  },
  {
    id: 'lastName',
    header: 'Příjmení',
    width: 104,
    locked: true,
    defaultVisible: true,
    sortValue: (s) => s.lastName,
    cell: (s) => <span className="font-semibold">{s.lastName}</span>,
  },
  { id: 'firstName', header: 'Jméno', width: 80, defaultVisible: true, sortValue: (s) => s.firstName, cell: (s) => s.firstName },
  {
    id: 'steps',
    header: 'Kroky',
    width: 152,
    defaultVisible: true,
    headerHint:
      'S stažení dat · K konturace · P plánování · O ověření (QA) · V zadání do R&V. Zelená = hotovo, oranžová = aktuální krok, fialová = po termínu, orámovaná = čeká, šedé písmeno = nevztahuje se. Najetím na krok uvidíte termín a řešitele.',
    // The strip has its own tooltip per step; a native title on the cell would cover it.
    cellTitle: () => '',
    text: (s) =>
      [
        s.currentStep ? `aktuální ${s.steps.find((x) => x.step === s.currentStep)?.shortCode ?? s.currentStep}` : 'vše hotovo',
        s.highlights.hasOverdueStep ? 'po termínu' : '',
      ]
        .filter(Boolean)
        .join(', '),
    // Overdue first, then by how far the series got.
    sortValue: (s) => (s.highlights.hasOverdueStep ? 0 : 10) + (s.currentStep ? STEP_ORDER.indexOf(s.currentStep) : 9),
    // Overdue shows as the purple step and the row's edge, so the strip needs no extra pill.
    cell: (s) => <StepStrip steps={s.steps} size="sm" {...qaStripProps(s.steps, s.courses)} />,
    skeleton: (
<SkeletonSteps />
    ),
  },
  {
    id: 'dataDownloadedBy',
    header: 'Staženo',
    width: 92,
    defaultVisible: true,
    headerHint: 'Fyzik, který stáhl data z CT simulátoru (řešitel kroku S, Stažení dat).',
    sortValue: (s) => s.dataDownloadedByName,
    cell: (s) => (s.dataDownloadedByName ? <Person name={s.dataDownloadedByName} /> : <span className="text-muted">–</span>),
    skeleton: <SkeletonPerson />,
  },
  {
    id: 'physician',
    header: 'Lékař',
    width: 92,
    defaultVisible: true,
    headerHint: 'Lékař, který dělá konturaci (řešitel kroku K).',
    sortValue: (s) => s.physicianName,
    cell: (s) => <Person name={s.physicianName} />,
    skeleton: <SkeletonPerson />,
  },
  {
    id: 'recordAndVerifyDate',
    header: 'OVS',
    width: 72,
    defaultVisible: true,
    headerHint:
      'Datum zadání do R&V (OVS): poslední pracovní den před zahájením. Počítá se samo z data zahájení, ručně se nemění. Do té doby musí být plán ověřený.',
    sortValue: (s) => s.recordAndVerifyDate,
    text: (s) => formatDate(s.recordAndVerifyDate),
    cell: (s) => dateCell(s.recordAndVerifyDate),
  },
  {
    id: 'startDate',
    header: 'Zahájení',
    width: 84,
    defaultVisible: true,
    headerHint: 'Den zahájení ozařování. Tučně = začíná dnes až za 3 dny.',
    sortValue: (s) => s.startDate,
    text: (s) => formatDate(s.startDate),
    cellTitle: (s) =>
      s.startDate ? [formatDate(s.startDate), s.daysToStart !== null && s.daysToStart >= 0 ? relativeDays(s.daysToStart) : ''].filter(Boolean).join(', ') : undefined,
    // Starts within 3 days stand out, as the KPI „Zahájení do 3 dnů“ does.
    cellClassName: (s) => (s.daysToStart !== null && s.daysToStart >= 0 && s.daysToStart <= 3 ? 'font-semibold' : undefined),
    cell: (s) => dateCell(s.startDate),
  },
  {
    id: 'contouringDate',
    header: 'Zakreslení',
    width: 88,
    defaultVisible: true,
    headerHint:
      'Datum, do kdy má lékař hotovou konturaci (zakreslení cílových objemů). Je to termín kroku K; od něj se počítá termín plánování.',
    sortValue: (s) => s.contouringDate,
    text: (s) => (s.highlights.missingContouringDate ? 'chybí' : formatDate(s.contouringDate)),
    cellTitle: (s) => (s.highlights.missingContouringDate ? '' : formatDate(s.contouringDate) || undefined),
    cell: (s) => (s.highlights.missingContouringDate ? missingContouring : dateCell(s.contouringDate)),
  },
  {
    id: 'planner',
    header: 'Plánuje',
    width: 92,
    defaultVisible: true,
    headerHint: 'Fyzik přiřazený k plánování. „Chybí“ = datum zakreslení je zadané, ale plánující ještě není.',
    sortValue: (s) => s.plannerName,
    text: (s) => (s.highlights.missingPlanner ? 'chybí' : s.plannerName),
    cellTitle: (s) => (s.highlights.missingPlanner ? '' : (s.plannerName ?? undefined)),
    cell: (s) => (s.highlights.missingPlanner ? missingPlanner : <Person name={s.plannerName} />),
    skeleton: <SkeletonPerson />,
  },
  {
    id: 'archived',
    header: 'Archiv',
    width: 60,
    align: 'center',
    headerHint: 'Archivovaná série. Archivované série ukazuje jen filtr Archiv.',
    // Shown by default as on the Access main screen, though only the Archiv filter lists archived series.
    defaultVisible: true,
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
    defaultVisible: true,
    sortValue: (s) => s.note,
    className: 'text-muted',
    cell: (s) => s.note,
  },
]

export const seriesRowId = (s: SeriesListItem) => s.id
export const seriesRowLabel = (s: SeriesListItem) => `${s.lastName} ${s.firstName} · ${formatBirthNumber(s.birthNumber)} · ${s.legacyCode ?? s.code}`
