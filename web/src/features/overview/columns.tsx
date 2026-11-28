import { useMemo } from 'react'
import type { Schemas } from '../../app/api'
import type { DataTableColumn, TableSort } from '../../components/table/DataTable'
import { Avatar } from '../../components/ui/Avatar'
import { Pill } from '../../components/ui/Pill'
import { cn } from '../../lib/cn'
import { StepStrip } from '../../components/ui/StepStrip'
import { formatDate, formatDateShort, relativeDays } from '../../ui/format'
import { useLookups, type SeriesListItem } from '../series/queries'
import { STEP_LABELS } from '../series/steps'

export type ApiSort = NonNullable<Schemas['SeriesSort']>

/** Header sorts the API can do; anything else (e.g. name descending) falls back to the default StartDate. */
export function toApiSort(sort: TableSort): ApiSort | undefined {
  if (!sort) return undefined
  if (sort.column === 'patient' && sort.direction === 'asc') return 'LastName'
  if (sort.column === 'contouring' && sort.direction === 'asc') return 'ContouringDate'
  if (sort.column === 'start') return sort.direction === 'desc' ? 'StartDateDesc' : undefined
  return undefined
}

export function fromApiSort(sort: ApiSort | undefined): TableSort {
  switch (sort) {
    case 'LastName':
      return { column: 'patient', direction: 'asc' }
    case 'ContouringDate':
      return { column: 'contouring', direction: 'asc' }
    case 'StartDateDesc':
      return { column: 'start', direction: 'desc' }
    case 'CreatedAtDesc':
      return null
    default:
      return { column: 'start', direction: 'asc' }
  }
}

const unique = (xs: (string | null)[]) => [...new Set(xs.filter(Boolean))].join(', ')

const flags = (s: SeriesListItem) =>
  [
    s.courses.length === 0 && 'bez kurzu',
    s.hasOpenDataIssue && 'datová chyba',
    s.highlights.missingPlanner && 'chybí plánující',
  ].filter((x): x is string => !!x)

const place = (s: SeriesListItem) =>
  [unique(s.courses.map((c) => c.siteName)), unique(s.courses.map((c) => c.techniqueName)), unique(s.courses.map((c) => c.machineName))]
    .filter(Boolean)
    .join(' · ')

const currentLate = (s: SeriesListItem) => s.steps.some((x) => x.step === s.currentStep && x.isLate)

export const rowLabel = (s: SeriesListItem) => `${s.lastName} ${s.firstName} · ${s.birthNumber} · ${s.code}`

export function useOverviewColumns(): DataTableColumn<SeriesListItem>[] {
  const { data: lookups } = useLookups()
  return useMemo(() => {
    const stepName = (step: SeriesListItem['currentStep']) =>
      step ? (lookups?.steps.find((x) => x.step === step)?.displayName ?? STEP_LABELS[step]) : null

    return [
      {
        id: 'patient',
        header: 'Pacient',
        sortable: true,
        text: (s) => `${s.lastName} ${s.firstName}, ${s.birthNumber}`,
        cell: (s) => (
          <div className="py-1.5 whitespace-normal">
            <div className="font-semibold text-ink">
              {s.lastName} {s.firstName}
            </div>
            <div className="text-caption text-muted tabular-nums">{s.birthNumber}</div>
          </div>
        ),
      },
      {
        id: 'series',
        header: 'Série · kurzy',
        text: (s) => [s.code, ...s.courses.map((c) => c.code), place(s), ...flags(s)].filter(Boolean).join(', '),
        className: 'max-w-[16rem]',
        cell: (s) => (
          <div className="min-w-0 py-1.5 whitespace-normal">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="font-medium tabular-nums">{s.code}</span>
              {s.courses.length > 0 && (
                <span className="text-caption text-muted tabular-nums">{s.courses.map((c) => c.code).join(' ')}</span>
              )}
              {s.courses.length === 0 && <Pill tone="caution">Bez kurzu</Pill>}
              {s.hasOpenDataIssue && <Pill tone="data">Datová chyba</Pill>}
              {s.highlights.missingPlanner && <Pill tone="caution">Chybí plánující</Pill>}
            </div>
            {place(s) && <div className="mt-0.5 truncate text-caption text-muted">{place(s)}</div>}
          </div>
        ),
        cellTitle: (s) => place(s) || undefined,
      },
      {
        id: 'steps',
        header: 'Kroky',
        text: (s) =>
          [
            s.currentStep ? `aktuální ${s.steps.find((x) => x.step === s.currentStep)?.shortCode ?? s.currentStep}` : 'vše hotovo',
            s.highlights.hasOverdueStep ? 'po termínu' : '',
          ]
            .filter(Boolean)
            .join(', '),
        cell: (s) => <StepStrip steps={s.steps} size="sm" />,
      },
      {
        id: 'contouring',
        header: 'Zakreslení',
        sortable: true,
        text: (s) => (s.highlights.missingContouringDate ? 'chybí' : formatDate(s.contouringDate)),
        cellTitle: (s) => (s.highlights.missingContouringDate ? 'Chybí datum zakreslení' : undefined),
        cell: (s) =>
          s.highlights.missingContouringDate ? (
            <Pill tone="caution">Chybí</Pill>
          ) : (
            <span className="tabular-nums">{formatDateShort(s.contouringDate) || '–'}</span>
          ),
      },
      {
        id: 'start',
        header: 'Zahájení',
        sortable: true,
        text: (s) =>
          [formatDate(s.startDate), s.recordAndVerifyDate ? `R&V ${formatDate(s.recordAndVerifyDate)}` : ''].filter(Boolean).join(', '),
        cell: (s) => (
          <div className="py-1.5 tabular-nums">
            <div>
              {formatDateShort(s.startDate) || <span className="text-muted">–</span>}
              {s.daysToStart !== null && s.daysToStart >= 0 && (
                <span className={s.daysToStart <= 3 ? 'font-semibold text-ink' : 'text-muted'}> · {relativeDays(s.daysToStart)}</span>
              )}
            </div>
            <div className="text-caption text-muted">R&amp;V {formatDateShort(s.recordAndVerifyDate) || '–'}</div>
          </div>
        ),
      },
      {
        id: 'holder',
        header: 'Kdo má sérii',
        text: (s) => {
          const step = stepName(s.currentStep)
          if (!step) return 'vše hotovo'
          return [step, currentLate(s) ? 'po termínu' : '', s.currentAssigneeName ?? 'nepřiřazeno']
            .filter(Boolean)
            .join(', ')
        },
        cell: (s) => {
          const step = stepName(s.currentStep)
          if (!step) return <Pill tone="ok">Vše hotovo</Pill>
          const late = currentLate(s)
          return (
            <div className="max-w-40 py-1.5" title={late ? `${step} · po termínu` : step}>
              <div className={cn('truncate text-caption', late ? 'font-semibold text-warn' : 'text-muted')}>
                {step}
                {late && ' · po termínu'}
              </div>
              <div className="mt-0.5 flex min-w-0 items-center gap-2">
                {s.currentAssigneeName ? (
                  <>
                    <Avatar name={s.currentAssigneeName} />
                    <span className="truncate font-medium">{s.currentAssigneeName}</span>
                  </>
                ) : (
                  <span className="text-muted">nepřiřazeno</span>
                )}
              </div>
            </div>
          )
        },
      },
    ]
  }, [lookups])
}
