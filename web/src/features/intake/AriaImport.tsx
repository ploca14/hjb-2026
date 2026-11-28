import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { FileInput, FileInputDropzone, FileInputTrigger, type FileRejection } from '@ui-sdk/react/file-input'
import { CircleCheck, FileUp, FileWarning, History, Undo2 } from 'lucide-react'
import { useRef, useState, type ReactNode } from 'react'
import { api, unwrap, type Schemas } from '../../app/api'
import { useHasPermission } from '../../app/auth'
import { P } from '../../app/permissions'
import { DataTable, type DataTableColumn } from '../../components/table/DataTable'
import { Button, buttonClass } from '../../components/ui/Button'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '../../components/ui/Dialog'
import { InfoHint } from '../../components/ui/InfoHint'
import { toast } from '../../components/ui/toast'
import { cn } from '../../lib/cn'
import { errorText } from '../../ui/errors'
import { formatDate, formatDateTime } from '../../ui/format'
import { BlockSkeleton, EmptyState, ErrorNotice, TableSkeleton } from '../admin/pageKit'
import { toastError } from '../admin/toastError'
import { cardClass, plural, ResultHead, UploadOutcome, type UploadShown } from './UploadCsv'

type Source = Schemas['PatientActivitySourceDto']
type Import = Schemas['PatientActivityImportDto']

// Same limit as PatientActivityCsv.MaxUploadBytes on the server.
const MAX_BYTES = 50 * 1024 * 1024
const KEY = ['dashboard', 'patient-activity'] as const

const count = (n: number) => n.toLocaleString('cs-CZ')
const appointments = (n: number) => `${count(n)} ${plural(n, 'termín', 'termíny', 'termínů')}`
const period = (from?: string | null, to?: string | null) =>
  from && to ? (from === to ? formatDate(from) : `${formatDate(from)} – ${formatDate(to)}`) : '–'

function rejectionText(rejected: FileRejection[]) {
  const first = rejected[0]
  if (!first) return 'Soubor nešel nahrát.'
  if (first.reasons.includes('file-too-large')) return 'Soubor je větší než 50 MB.'
  if (first.reasons.includes('file-type')) return 'Nahrát jde jen soubor s příponou .csv.'
  return 'Nahrát jde jen jeden soubor CSV.'
}

function Title() {
  return (
    <h2 className="m-0 flex items-center gap-1.5 text-h3 font-semibold text-ink">
      Export termínů z ARIA
      <InfoHint label="Formát exportu" align="start" wide>
        Export PatientActivity z ARIA. Sloupce AppointmentDateTime, ActivityNameENU, DimPatientID, AppointmentStatus,
        MachineId, volitelně ActivityStartDateTime a ActivityEndDateTime. Na pořadí ani dalších sloupcích nezáleží.
        Oddělovač čárka nebo středník, kódování UTF-8, soubor do 50 MB.
      </InfoHint>
    </h2>
  )
}

/**
 * The ARIA tab of the Import page: which appointment export Provoz LU1–LU5 computes from, uploading a new one (it
 * replaces the data whole), going back to the pack's file, and the upload history.
 */
export function AriaImport() {
  const has = useHasPermission()
  const canUpload = has(P.intakeConfirm)
  const source = useQuery({ queryKey: KEY, queryFn: () => unwrap(api.GET('/api/dashboard/patient-activity')) })

  const body = (
    <>
      {source.error && <ErrorNotice error={source.error} className="mt-4" />}
      {source.isLoading && <BlockSkeleton className="mt-4 h-16" />}
      {source.data && <Facts source={source.data} />}
      <div className="mt-6">
        <h3 className="m-0 mb-3 text-body font-semibold text-ink">Historie nahrání</h3>
        {source.isLoading && <TableSkeleton rows={3} cols={5} />}
        {source.data && <HistoryTable rows={source.data.history} canUpload={canUpload} />}
      </div>
    </>
  )

  if (!canUpload)
    return (
      <section className={cardClass}>
        <Title />
        <p className="m-0 mt-0.5 text-small text-muted">Provoz LU1–LU5 počítá z tohoto souboru.</p>
        {body}
      </section>
    )
  return <UploadCard source={source.data}>{body}</UploadCard>
}

function UploadCard({ source, children }: { source: Source | undefined; children: ReactNode }) {
  const qc = useQueryClient()
  const [shown, setShown] = useState<UploadShown<Import> | null>(null)
  const [resetOpen, setResetOpen] = useState(false)
  const cardRef = useRef<HTMLDivElement>(null)
  const refresh = () => {
    qc.invalidateQueries({ queryKey: KEY })
    // Provoz recomputes from the new file at once (its queries are keyed ['get', '/api/dashboard/machines', …]).
    qc.invalidateQueries({ predicate: (q) => q.queryKey[1] === '/api/dashboard/machines' })
  }

  const upload = useMutation({
    mutationFn: (file: File) =>
      unwrap(
        api.POST('/api/dashboard/patient-activity', {
          body: {},
          bodySerializer: () => {
            const form = new FormData()
            form.append('file', file)
            return form
          },
        }),
      ),
    onMutate: (file) => {
      setShown({ kind: 'uploading', fileName: file.name })
      const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
      cardRef.current?.scrollIntoView({ block: 'nearest', behavior: reduce ? 'auto' : 'smooth' })
    },
    onSuccess: (result, file) => {
      setShown({ kind: 'done', fileName: file.name, result })
      refresh()
    },
    onError: (e, file) => setShown({ kind: 'error', fileName: file.name, message: errorText(e) }),
  })

  const reset = useMutation({
    mutationFn: () => unwrap(api.DELETE('/api/dashboard/patient-activity')),
    onSuccess: () => {
      setResetOpen(false)
      setShown(null)
      toast({ title: 'Provoz znovu počítá z dat ze zadání.', tone: 'ok' })
      refresh()
    },
    onError: (e) => toastError('Data se nepodařilo vrátit', e),
  })

  const uploading = upload.isPending

  return (
    // agent-confirm-ok: marked on FileInputTrigger; this root wraps the history table, which the assistant may read
    <FileInput
      value={[]}
      accept={['.csv', 'text/csv']}
      maxSize={MAX_BYTES}
      disabled={uploading}
      onValueChange={(_, details) => {
        const file = details.added[0]
        if (file) upload.mutate(file)
      }}
      onReject={(rejected) => {
        if (rejected.length) setShown({ kind: 'error', fileName: rejected[0]?.file.name ?? '', message: rejectionText(rejected) })
      }}
      announcement={() => null}
    >
      <FileInputDropzone
        ref={cardRef}
        target="document"
        className={cn(
          'block',
          cardClass,
          'transition-[border-color] duration-150 ease-out motion-reduce:transition-none',
          'data-dragging:border-dashed data-dragging:border-ink data-drag-reject:border-warn',
        )}
      >
        {(zone) => (
          <>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
              <div className="flex min-w-0 flex-1 basis-72 flex-col gap-0.5">
                <Title />
                <p className={cn('m-0 text-small', zone.dragReject ? 'text-warn' : zone.dragging ? 'text-ink' : 'text-muted')}>
                  {zone.dragReject
                    ? 'Tohle není soubor CSV.'
                    : zone.dragging
                      ? 'Pusťte soubor, hned se nahraje.'
                      : 'Provoz LU1–LU5 počítá z tohoto souboru. Nový export nahradí současná data.'}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {source?.origin === 'Upload' && (
                  <Button type="button" variant="ghost" icon={Undo2} onClick={() => setResetOpen(true)}>
                    Vrátit data ze zadání
                  </Button>
                )}
                <FileInputTrigger
                  className={buttonClass()}
                  aria-label="Nahrát export"
                  data-agent-confirm="Nahraje export z ARIA a nahradí jím data, ze kterých počítá Provoz LU1–LU5."
                >
                  <FileUp aria-hidden size={18} className="shrink-0" />
                  Nahrát export
                </FileInputTrigger>
              </div>
            </div>
            <UploadOutcome
              shown={shown}
              onDismiss={() => setShown(null)}
              renderDone={(fileName, result, dismiss) => <Done fileName={fileName} result={result} onDismiss={dismiss} />}
            />
            {children}
          </>
        )}
      </FileInputDropzone>

      <Dialog open={resetOpen} onOpenChange={(open) => setResetOpen(open)}>
        <DialogContent size="sm">
          <DialogTitle>Vrátit data ze zadání?</DialogTitle>
          <DialogDescription>
            Provoz LU1–LU5 bude znovu počítat z PatientActivity.csv ze zadání. Nahraný soubor zůstane v archivu na serveru.
          </DialogDescription>
          <DialogFooter>
            <DialogClose className={buttonClass({ variant: 'secondary' })}>Zrušit</DialogClose>
            <Button
              icon={Undo2}
              disabled={reset.isPending}
              data-agent-confirm="Vrátí Provoz LU1–LU5 na data ze zadání a nahraný export odloží do archivu."
              onClick={() => reset.mutateAsync().catch(() => undefined)}
            >
              Vrátit
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </FileInput>
  )
}

/** What Provoz computes from right now: file, appointments, period and who uploaded it. */
function Facts({ source }: { source: Source }) {
  const items: [string, ReactNode][] = [
    [
      'Soubor',
      <span className="flex min-w-0 items-baseline gap-2">
        <span className="truncate font-mono text-caption">{source.fileName}</span>
        {source.origin === 'Pack' && <span className="shrink-0 text-small text-muted">ze zadání</span>}
      </span>,
    ],
    ['Termíny', <span className="tabular-nums">{count(source.rows)}</span>],
    ['Období', <span className="tabular-nums">{period(source.firstDay, source.lastDay)}</span>],
    [
      'Nahráno',
      source.uploadedAt ? (
        <span>
          <span className="tabular-nums">{formatDateTime(source.uploadedAt)}</span> <span className="text-muted">{source.uploadedBy}</span>
        </span>
      ) : (
        <span className="text-muted">součást zadání</span>
      ),
    ],
  ]
  return (
    <dl className="m-0 mt-4 grid grid-cols-2 gap-x-6 gap-y-3 border-t border-line pt-4 sm:grid-cols-4">
      {items.map(([label, value]) => (
        <div key={label} className="flex min-w-0 flex-col gap-0.5">
          <dt className="text-caption text-muted">{label}</dt>
          <dd className="m-0 min-w-0 text-body text-ink">{value}</dd>
        </div>
      ))}
    </dl>
  )
}

function Done({ fileName, result, onDismiss }: { fileName: string; result: Import; onDismiss: () => void }) {
  const skipped = result.skipped
  return (
    <ResultHead
      icon={
        skipped ? (
          <FileWarning aria-hidden size={18} className="mt-0.5 shrink-0 text-warn" />
        ) : (
          <CircleCheck aria-hidden size={18} className="mt-0.5 shrink-0 text-ok" />
        )
      }
      title={`Nahráno ${appointments(result.rows)} (${period(result.firstDay, result.lastDay)}). Provoz už počítá z nového souboru.`}
      fileName={fileName}
      hint={
        skipped
          ? `${count(skipped)} ${plural(skipped, 'řádek vynechán', 'řádky vynechány', 'řádků vynecháno')} (chybí datum termínu nebo přístroj)`
          : undefined
      }
      onDismiss={onDismiss}
    />
  )
}

function HistoryTable({ rows, canUpload }: { rows: Import[]; canUpload: boolean }) {
  const columns: DataTableColumn<Import>[] = [
    {
      id: 'at',
      header: 'Kdy',
      sortValue: (r) => r.at,
      text: (r) => formatDateTime(r.at),
      cell: (r) => <span className="tabular-nums">{formatDateTime(r.at)}</span>,
    },
    {
      id: 'action',
      header: 'Co se stalo',
      text: (r) => (r.action === 'Reset' ? 'Vráceno na data ze zadání' : `Nahráno ${r.fileName ?? ''}`.trim()),
      cell: (r) =>
        r.action === 'Reset' ? (
          <span className="text-small text-muted">Vráceno na data ze zadání</span>
        ) : (
          <span className="font-mono text-caption">{r.fileName}</span>
        ),
    },
    {
      id: 'rows',
      header: 'Termíny',
      align: 'end',
      sortValue: (r) => r.rows,
      text: (r) => count(r.rows),
      cell: (r) => <span className="tabular-nums">{count(r.rows)}</span>,
    },
    {
      id: 'period',
      header: 'Období',
      text: (r) => period(r.firstDay, r.lastDay),
      cell: (r) => <span className="tabular-nums">{period(r.firstDay, r.lastDay)}</span>,
    },
    { id: 'by', header: 'Kdo', sortValue: (r) => r.by ?? '', cell: (r) => <span className="text-small">{r.by}</span> },
  ]
  return (
    <DataTable
      label="Historie nahrání exportu z ARIA"
      columns={columns}
      rows={rows}
      getRowId={(r) => r.id}
      rowLabel={(r) => `${formatDateTime(r.at)} ${r.fileName ?? ''}`}
      openOnClick={false}
      empty={
        <EmptyState
          icon={History}
          title="Zatím nic nenahráno"
          hint={canUpload ? 'Provoz počítá z exportu ze zadání. Nový export přetáhněte kamkoli na stránku.' : 'Provoz počítá z exportu ze zadání.'}
        />
      }
    />
  )
}

