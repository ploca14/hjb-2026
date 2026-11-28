import { useMutation, useQueryClient } from '@tanstack/react-query'
import { FileInput, FileInputDropzone, FileInputTrigger, type FileRejection } from '@ui-sdk/react/file-input'
import { Progress, ProgressIndicator, ProgressLabel, ProgressTrack } from '@ui-sdk/react/progress'
import { CircleCheck, Download, FileUp, FileWarning, X } from 'lucide-react'
import { useRef, useState, type ReactNode } from 'react'
import { api, unwrap, type Schemas } from '../../app/api'
import { Button, IconButton, buttonClass } from '../../components/ui/Button'
import { InfoHint } from '../../components/ui/InfoHint'
import { cn } from '../../lib/cn'
import { errorText } from '../../ui/errors'

type Result = Schemas['IntakeUploadResultDto']
type Row = Schemas['IntakeCsvRowResult']

// Same limit as IntakeCsv.MaxUploadBytes on the server.
const MAX_BYTES = 10 * 1024 * 1024
const SAMPLE = '/vzor-import-ct.csv'

/** Czech plural: 1 / 2–4 / 0 and 5+. */
export const plural = (n: number, one: string, few: string, many: string) => (n === 1 ? one : n >= 2 && n <= 4 ? few : many)

/** "Načteno 12 záznamů, 1 odmítnut, 2 už byly ve frontě." */
function summary(r: Pick<Result, 'rowsQueued' | 'rowsRejected' | 'rowsDuplicate'>) {
  const q = r.rowsQueued
  const parts = [
    q === 0
      ? 'Žádný nový záznam'
      : `${plural(q, 'Načten', 'Načteny', 'Načteno')} ${q} ${plural(q, 'záznam', 'záznamy', 'záznamů')}`,
  ]
  if (r.rowsRejected) parts.push(`${r.rowsRejected} ${plural(r.rowsRejected, 'odmítnut', 'odmítnuty', 'odmítnuto')}`)
  if (r.rowsDuplicate)
    parts.push(`${r.rowsDuplicate} už ${plural(r.rowsDuplicate, 'byl', 'byly', 'bylo')} ve frontě`)
  return `${parts.join(', ')}.`
}

const rowReason = (row: Row) =>
  row.outcome === 'Duplicate' ? 'Už je ve frontě, znovu se nepřidal.' : row.errors.join(' ') || 'Neplatný řádek.'

/** What the result region under an upload card shows. */
export type UploadShown<R> =
  | { kind: 'uploading'; fileName: string }
  | { kind: 'done'; fileName: string; result: R }
  | { kind: 'error'; fileName: string; message: string }
type Shown = UploadShown<Result>

function rejectionText(rejected: FileRejection[]) {
  const first = rejected[0]
  if (!first) return 'Soubor nešel nahrát.'
  if (first.reasons.includes('file-too-large')) return 'Soubor je větší než 10 MB. Rozdělte ho na menší dávky.'
  if (first.reasons.includes('file-type')) return 'Nahrát jde jen soubor s příponou .csv.'
  return 'Nahrát jde jen jeden soubor CSV.'
}

export const cardClass = 'rounded-lg border border-line bg-surface p-5 shadow-card'

function Title() {
  return (
    <h2 className="m-0 flex items-center gap-1.5 text-h3 font-semibold text-ink">
      Dávky CSV
      <InfoHint label="Formát CSV" align="start" wide>
        {/* <wbr> lets the long header wrap after a comma instead of running out of the bubble. */}
        Hlavička PatientId,<wbr />LastName,<wbr />FirstName,<wbr />CourseId,<wbr />CtSimDate. Hodnoty oddělené čárkou
        nebo středníkem, datum dd.MM.yyyy, kódování UTF-8, soubor do 10 MB.
      </InfoHint>
    </h2>
  )
}

/**
 * The „Dávky CSV“ card of the Import page. With `canUpload` its header holds „Stáhnout vzor“ and „Nahrát CSV“, and the
 * whole card is the drop zone for a CSV dropped anywhere on the page. The server parses an uploaded file exactly like
 * the intake folder; the valid rows join the queue. `children` is the batch list.
 */
export function CsvBatchesCard({ canUpload, children }: { canUpload: boolean; children: ReactNode }) {
  if (!canUpload)
    return (
      <section className={cardClass}>
        <div className="mb-4">
          <Title />
        </div>
        {children}
      </section>
    )
  return <UploadCard>{children}</UploadCard>
}

function UploadCard({ children }: { children: ReactNode }) {
  const qc = useQueryClient()
  const [shown, setShown] = useState<Shown | null>(null)
  const cardRef = useRef<HTMLDivElement>(null)

  const upload = useMutation({
    mutationFn: (file: File) =>
      unwrap(
        api.POST('/api/intake/upload', {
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
      // A file dropped higher up on the page: bring the card with the progress and the result into view.
      const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
      cardRef.current?.scrollIntoView({ block: 'nearest', behavior: reduce ? 'auto' : 'smooth' })
    },
    onSuccess: (result, file) => {
      setShown({ kind: 'done', fileName: file.name, result })
      qc.invalidateQueries({ queryKey: ['intake'] })
    },
    onError: (e, file) => setShown({ kind: 'error', fileName: file.name, message: errorText(e) }),
  })

  const uploading = upload.isPending

  return (
    // agent-confirm-ok: marked on FileInputTrigger; this root wraps the batch table, which the assistant may read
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
      {/* The card is the drop zone, and it takes files dropped anywhere on the page. */}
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
                      : 'Ze složky CT i nahrané ručně. Soubor můžete přetáhnout kamkoli na stránku.'}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  icon={Download}
                  onClick={() => Object.assign(document.createElement('a'), { href: SAMPLE, download: 'vzor-import-ct.csv' }).click()}
                >
                  Stáhnout vzor
                </Button>
                <FileInputTrigger className={buttonClass()} aria-label="Nahrát CSV" data-agent-confirm="Nahraje CSV a přidá z něj CT záznamy k potvrzení.">
                  <FileUp aria-hidden size={18} className="shrink-0" />
                  Nahrát CSV
                </FileInputTrigger>
              </div>
            </div>
            <UploadOutcome
              shown={shown}
              onDismiss={() => setShown(null)}
              renderDone={(fileName, result, dismiss) => <Done fileName={fileName} result={result} onDismiss={dismiss} />}
            />
            <div className="mt-4">{children}</div>
          </>
        )}
      </FileInputDropzone>
    </FileInput>
  )
}

/** The result under the card header. Its height animates open (≤200 ms ease-out) instead of pushing the page in one jump. */
export function UploadOutcome<R>({
  shown,
  onDismiss,
  renderDone,
}: {
  shown: UploadShown<R> | null
  onDismiss: () => void
  renderDone: (fileName: string, result: R, onDismiss: () => void) => ReactNode
}) {
  // Keep the last content while the region closes, so it collapses instead of blanking first.
  const [last, setLast] = useState(shown)
  if (shown && shown !== last) setLast(shown)
  const content = shown ?? last

  return (
    <div
      className={cn(
        'grid transition-[grid-template-rows,opacity] duration-200 ease-out motion-reduce:transition-none',
        shown ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0',
      )}
      aria-live="polite"
      inert={!shown}
    >
      <div className="min-h-0 overflow-hidden">
        {content && (
          <div className="mt-4 border-t border-line pt-4">
            {content.kind === 'uploading' && (
              <Progress value={null} className="flex flex-col gap-2">
                <ProgressLabel className="text-small text-ink">
                  Nahrávám <span className="font-mono text-caption">{content.fileName}</span>…
                </ProgressLabel>
                <ProgressTrack className="relative h-1.5 overflow-hidden rounded-full bg-line">
                  <ProgressIndicator className="absolute inset-y-0 w-1/3 animate-sweep rounded-full bg-brand motion-reduce:w-full motion-reduce:animate-none" />
                </ProgressTrack>
              </Progress>
            )}
            {content.kind === 'error' && (
              <ResultHead
                icon={<FileWarning aria-hidden size={18} className="mt-0.5 shrink-0 text-warn" />}
                title={content.message}
                fileName={content.fileName}
                onDismiss={onDismiss}
              />
            )}
            {content.kind === 'done' && renderDone(content.fileName, content.result, onDismiss)}
          </div>
        )}
      </div>
    </div>
  )
}

export function ResultHead({
  icon,
  title,
  fileName,
  hint,
  onDismiss,
}: {
  icon: ReactNode
  title: string
  fileName: string
  hint?: string
  onDismiss: () => void
}) {
  return (
    <div className="flex items-start gap-3">
      {icon}
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <p className="m-0 text-body font-medium text-ink">{title}</p>
        <p className="m-0 truncate text-small text-muted">
          <span className="font-mono text-caption">{fileName}</span>
          {hint && ` · ${hint}`}
        </p>
      </div>
      <IconButton size="sm" icon={X} aria-label="Skrýt výsledek nahrání" onClick={onDismiss} className="-mt-1 -mr-1" />
    </div>
  )
}

function Done({ fileName, result, onDismiss }: { fileName: string; result: Result; onDismiss: () => void }) {
  const problems = result.rows.filter((r) => r.outcome === 'Rejected')
  const duplicates = result.rows.filter((r) => r.outcome === 'Duplicate')
  const listed = [...problems, ...duplicates].sort((a, b) => a.line - b.line)
  const clean = result.rowsRejected === 0
  return (
    <div className="flex flex-col gap-3">
      <ResultHead
        icon={
          clean ? (
            <CircleCheck aria-hidden size={18} className="mt-0.5 shrink-0 text-ok" />
          ) : (
            <FileWarning aria-hidden size={18} className="mt-0.5 shrink-0 text-warn" />
          )
        }
        title={summary(result)}
        fileName={fileName}
        hint={result.rowsQueued ? 'nové záznamy čekají výše na potvrzení' : undefined}
        onDismiss={onDismiss}
      />
      {listed.length > 0 && (
        <ul aria-label="Řádky, které se nepřidaly" className="m-0 flex max-h-48 list-none flex-col overflow-y-auto pl-[30px]">
          {listed.map((row) => (
            <li key={row.line} className="flex gap-3 border-t border-line py-1.5 text-small first:border-t-0">
              <span className="w-16 shrink-0 text-muted tabular-nums">Řádek {row.line}</span>
              <span className={cn('min-w-0', row.outcome === 'Rejected' ? 'text-ink' : 'text-muted')}>{rowReason(row)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
