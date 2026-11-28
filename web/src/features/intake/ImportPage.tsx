import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { CheckboxGroup } from '@ui-sdk/react/checkbox'
import { Check, FileWarning, Inbox, RotateCw, X } from 'lucide-react'
import { useState } from 'react'
import { useUrlState } from '../../lib/useUrlState'
import { api, unwrap, type Schemas } from '../../app/api'
import { useHasPermission } from '../../app/auth'
import { P } from '../../app/permissions'
import { PageHeader } from '../../components/shell/PageHeader'
import { DataTable, type DataTableColumn } from '../../components/table/DataTable'
import { Button, buttonClass } from '../../components/ui/Button'
import { ButtonLink } from '../../components/ui/ButtonLink'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '../../components/ui/Dialog'
import { Field, FieldLabel, TextInput } from '../../components/ui/Field'
import { Pill, type PillTone } from '../../components/ui/Pill'
import { toast } from '../../components/ui/toast'
import { TruncatedText } from '../../components/ui/Tooltip'
import { formatBirthNumber, formatDate, formatDateTime } from '../../ui/format'
import { Checkbox, ChipButtons, type ChipButton, EmptyState, ErrorNotice, TableSkeleton } from '../admin/pageKit'
import { toastError } from '../admin/toastError'
import { CsvBatchesCard } from './UploadCsv'

type Status = Schemas['IntakeStatus']
type Record_ = Schemas['IntakeRecordDto']
type Batch = Schemas['IntakeBatchDto']
type StatusFilter = Status | 'all'

const proposalLabel: Record<Schemas['IntakeProposal'], [string, PillTone]> = {
  NewPatientAndSeries: ['Nový pacient + série', 'info'],
  ExistingPatientNewSeries: ['Existuje – jen nová série', 'ok'],
  SeriesExists: ['Série už existuje – přeskočit', 'caution'],
}
const statusLabel: Record<Status, [string, PillTone]> = {
  Pending: ['Čeká na potvrzení', 'info'],
  Confirmed: ['Potvrzeno', 'ok'],
  Rejected: ['Zamítnuto', 'neutral'],
  Skipped: ['Přeskočeno', 'neutral'],
  Failed: ['Chyba', 'warn'],
}
const SKIPPED_HINT = 'Duplicitní záznam, který už v systému je.'
const sourceLabel: Record<Schemas['IntakeSource'], string> = {
  Api: 'API',
  CsvFolder: 'CSV složka',
  Upload: 'CSV nahráno ručně',
}
const recordSource = (r: Record_) => (r.source === 'Upload' ? sourceLabel.Upload : `${sourceLabel[r.source]} · ${r.sourceSystem}`)

const filters: ChipButton<StatusFilter>[] = [
  { value: 'Pending', label: 'Ke kontrole' },
  { value: 'all', label: 'Vše' },
  { value: 'Confirmed', label: 'Potvrzené' },
  { value: 'Rejected', label: 'Zamítnuté' },
  { value: 'Skipped', label: 'Přeskočené', hint: SKIPPED_HINT },
  { value: 'Failed', label: 'Chyby' },
]

export function ImportPage() {
  const has = useHasPermission()
  const qc = useQueryClient()
  const navigate = useNavigate()
  const [filter, setFilter] = useUrlState<StatusFilter>('f', 'Pending', filters.map((f) => f.value))
  const [selected, setSelected] = useState<string[]>([])
  const [rejectOpen, setRejectOpen] = useState(false)
  const [reason, setReason] = useState('')
  const canDecide = has(P.intakeConfirm)
  const status = filter === 'all' ? undefined : filter

  const records = useQuery({
    queryKey: ['intake', status],
    queryFn: () => unwrap(api.GET('/api/intake', { params: { query: { status } } })),
    refetchInterval: 5000,
  })
  const pendingIds = (records.data ?? []).filter((r) => r.status === 'Pending').map((r) => String(r.id))
  const chosen = selected.filter((id) => pendingIds.includes(id)).map(Number)

  const done = (res: Schemas['IntakeDecisionResultDto'][]) => {
    const count = (st: Status) => res.filter((r) => r.status === st).length
    const errors = res.filter((r) => r.error)
    const parts = [
      count('Confirmed') && `potvrzeno ${count('Confirmed')}`,
      count('Skipped') && `přeskočeno ${count('Skipped')}`,
      count('Rejected') && `zamítnuto ${count('Rejected')}`,
      errors.length && `chyby ${errors.length}`,
    ].filter(Boolean)
    toast({
      title: `Hotovo: ${parts.join(', ')}.`,
      description: errors.length ? errors.map((r) => r.error).join(' · ') : undefined,
      tone: errors.length ? 'warn' : 'ok',
    })
    setSelected([])
    setReason('')
    qc.invalidateQueries({ queryKey: ['intake'] })
    qc.invalidateQueries({ queryKey: ['series'] })
  }
  const confirm = useMutation({
    mutationFn: (ids: number[]) => unwrap(api.POST('/api/intake/confirm', { body: { ids } })),
    onSuccess: done,
    onError: (e) => toastError('Potvrzení se nepovedlo', e),
  })
  const reject = useMutation({
    mutationFn: (ids: number[]) => unwrap(api.POST('/api/intake/reject', { body: { ids, reason: reason || null } })),
    onSuccess: (res) => {
      setRejectOpen(false)
      done(res)
    },
    onError: (e) => toastError('Zamítnutí se nepovedlo', e),
  })

  const columns: DataTableColumn<Record_>[] = [
    {
      id: 'select',
      header: 'Výběr',
      width: '3.5rem',
      align: 'center',
      cell: (r) =>
        canDecide && r.status === 'Pending' ? <Checkbox value={String(r.id)} aria-label={`Vybrat ${r.lastName}`} /> : null,
    },
    {
      id: 'patient',
      header: 'Pacient',
      sortValue: (r) => `${r.lastName} ${r.firstName}`,
      text: (r) => `${r.lastName} ${r.firstName}, ${formatBirthNumber(r.birthNumber)}`,
      cell: (r) => (
        <div className="flex flex-col leading-tight">
          <span className="font-semibold">
            {r.lastName} {r.firstName}
          </span>
          <span className="text-caption text-muted tabular-nums">{formatBirthNumber(r.birthNumber)}</span>
        </div>
      ),
    },
    { id: 'course', header: 'Kurz', sortValue: (r) => r.courseCode, cell: (r) => <span className="font-semibold">{r.courseCode}</span> },
    {
      id: 'ct',
      header: 'CT simulace',
      sortValue: (r) => r.ctSimulationDate,
      text: (r) => formatDate(r.ctSimulationDate),
      cell: (r) => <span className="tabular-nums">{formatDate(r.ctSimulationDate)}</span>,
    },
    {
      id: 'proposal',
      header: 'Návrh',
      headerHint: 'Co import udělá: nový pacient + série, nebo nový kurz k existující sérii.',
      text: (r) => proposalLabel[r.proposal][0],
      cell: (r) => <Pill tone={proposalLabel[r.proposal][1]}>{proposalLabel[r.proposal][0]}</Pill>,
    },
    {
      id: 'status',
      header: 'Stav',
      text: (r) => [statusLabel[r.status][0], r.error].filter(Boolean).join(': '),
      cell: (r) => (
        <div className="flex flex-col items-start gap-0.5 py-1.5">
          <Pill tone={statusLabel[r.status][1]} hint={r.status === 'Skipped' ? SKIPPED_HINT : undefined}>
            {statusLabel[r.status][0]}
          </Pill>
          {r.error && <TruncatedText text={r.error} className="max-w-72 text-caption text-warn" />}
          {r.resolvedAt && (
            <span className="text-caption text-muted">
              {formatDateTime(r.resolvedAt)} {r.resolvedByName}
            </span>
          )}
          {r.seriesId && (
            <ButtonLink variant="text" className="text-caption" to="/series/$id" params={{ id: String(r.seriesId) }}>
              otevřít sérii →
            </ButtonLink>
          )}
        </div>
      ),
    },
    {
      id: 'source',
      header: 'Zdroj',
      headerHint: 'Odkud záznam přišel: API CT simulátoru, CSV soubor ve sdílené složce, nebo CSV nahrané na této stránce.',
      sortValue: (r) => r.receivedAt,
      text: (r) => `${recordSource(r)}, ${formatDateTime(r.receivedAt)}`,
      cell: (r) => (
        <div className="flex flex-col text-caption text-muted">
          <span>{recordSource(r)}</span>
          <span className="tabular-nums">{formatDateTime(r.receivedAt)}</span>
        </div>
      ),
    },
  ]

  const showBar = canDecide && pendingIds.length > 0

  return (
    <>
      <PageHeader title="Import z CT" subtitle="Pacienti z CT simulátoru (API, CSV složka, ruční nahrání) čekající na kontrolu" />
      <div className="flex flex-col gap-6">
        <ChipButtons
          label="Stav importu"
          options={filters}
          value={filter}
          onValueChange={(v) => {
            setFilter(v)
            setSelected([])
          }}
        />

        <CheckboxGroup value={selected} onValueChange={(next) => setSelected(next)} allValues={pendingIds} aria-label="Vybrané záznamy">
          {showBar && (
            <div className="mb-3 flex flex-wrap items-center gap-3 rounded-lg border border-line bg-surface px-4 py-3 shadow-card">
              <label className="inline-flex cursor-pointer items-center gap-2 text-small font-medium">
                <Checkbox parent aria-label="Vybrat vše" />
                Vybrat vše
              </label>
              <span className="text-small text-muted" aria-live="polite">
                Vybráno <b className="text-ink tabular-nums">{chosen.length}</b> z {pendingIds.length}
              </span>
              <div className="ml-auto flex flex-wrap items-center gap-2">
                <Button variant="secondary" icon={X} disabled={!chosen.length || reject.isPending} onClick={() => setRejectOpen(true)}>
                  Zamítnout vybrané
                </Button>
                <Button
                  icon={Check}
                  disabled={!chosen.length || confirm.isPending}
                  data-agent-confirm={`Potvrdí vybrané CT záznamy (${chosen.length}) a založí z nich série.`}
                  onClick={() => confirm.mutateAsync(chosen).catch(() => undefined)}>
                  Potvrdit vybrané
                </Button>
              </div>
            </div>
          )}

          {records.error && <ErrorNotice error={records.error} />}
          {records.isLoading && <TableSkeleton cols={7} />}
          {records.data && (
            <DataTable
              label="Záznamy z CT"
              columns={columns}
              rows={records.data}
              getRowId={(r) => r.id}
              rowLabel={(r) => `${r.lastName} ${r.firstName} ${r.birthNumber} ${r.courseCode}`}
              openOnClick={false}
              onOpenRow={(r) => r.seriesId && navigate({ to: '/series/$id', params: { id: String(r.seriesId) } })}
              rowClassName={(r) => (selected.includes(String(r.id)) ? 'bg-lane/60' : undefined)}
              empty={
                <EmptyState
                  icon={Inbox}
                  title={filter === 'Pending' ? 'Nic ke kontrole' : 'Žádné záznamy'}
                  hint={filter === 'Pending' ? 'Nové CT simulace se tu objeví samy, stránka se obnovuje každých 5 s.' : undefined}
                />
              }
            />
          )}
        </CheckboxGroup>

        <Dialog open={rejectOpen} onOpenChange={(open) => setRejectOpen(open)}>
          <DialogContent size="sm">
            <DialogTitle>Zamítnout {chosen.length === 1 ? 'vybraný záznam' : `${chosen.length} záznamů`}</DialogTitle>
            <DialogDescription>Zamítnuté záznamy nevytvoří pacienta ani sérii. Zůstanou v seznamu Zamítnuté.</DialogDescription>
            <form
              className="mt-4"
              onSubmit={(e) => {
                e.preventDefault()
                reject.mutate(chosen)
              }}
            >
              <Field>
                <FieldLabel>Důvod zamítnutí (nepovinné)</FieldLabel>
                <TextInput value={reason} onValueChange={(v) => setReason(v)} placeholder="např. duplicitní záznam" />
              </Field>
              <DialogFooter>
                <DialogClose className={buttonClass({ variant: 'secondary' })}>Zrušit</DialogClose>
                <Button type="submit" icon={X} disabled={reject.isPending || !chosen.length} data-agent-confirm={`Zamítne vybrané CT záznamy (${chosen.length}).`}>
                  Zamítnout
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>

        <Batches />
      </div>
    </>
  )
}

function Batches() {
  const has = useHasPermission()
  const qc = useQueryClient()
  const batches = useQuery({ queryKey: ['intake', 'batches'], queryFn: () => unwrap(api.GET('/api/intake/batches')) })
  const retry = useMutation({
    mutationFn: (id: number) => unwrap(api.POST('/api/intake/batches/{id}/retry', { params: { path: { id } } })),
    onSuccess: () => {
      toast({ title: 'Dávka se zpracovává znovu', tone: 'ok' })
      qc.invalidateQueries({ queryKey: ['intake'] })
    },
    onError: (e) => toastError('Dávku se nepodařilo zpracovat', e),
  })

  const columns: DataTableColumn<Batch>[] = [
    { id: 'file', header: 'Soubor', sortValue: (b) => b.fileName, cell: (b) => <span className="font-mono text-caption">{b.fileName}</span> },
    {
      id: 'source',
      header: 'Zdroj',
      text: (b) => (b.source === 'Upload' ? `Nahrál(a) ${b.uploadedByName ?? ''}`.trim() : 'CSV složka'),
      cell: (b) =>
        b.source === 'Upload' ? (
          <span className="text-small">
            <span className="text-muted">Nahrál(a)</span> {b.uploadedByName}
          </span>
        ) : (
          <span className="text-small text-muted">CSV složka</span>
        ),
    },
    {
      id: 'received',
      header: 'Přijato',
      sortValue: (b) => b.receivedAt,
      text: (b) => formatDateTime(b.receivedAt),
      cell: (b) => <span className="tabular-nums">{formatDateTime(b.receivedAt)}</span>,
    },
    {
      id: 'rows',
      header: 'Řádky (přijato / načteno)',
      align: 'end',
      text: (b) => `${b.rowsAccepted} / ${b.rowsRead}`,
      cell: (b) => (
        <span className="tabular-nums">
          {b.rowsAccepted} / {b.rowsRead}
        </span>
      ),
    },
    {
      id: 'status',
      header: 'Stav',
      text: (b) => (b.status === 'Processed' ? 'Zpracováno' : 'Chyba'),
      cell: (b) => (b.status === 'Processed' ? <Pill tone="ok">Zpracováno</Pill> : <Pill tone="warn">Chyba</Pill>),
    },
  ]

  const canUpload = has(P.intakeConfirm)

  return (
    <CsvBatchesCard canUpload={canUpload}>
      {batches.error && <ErrorNotice error={batches.error} />}
      {batches.isLoading && <TableSkeleton rows={3} cols={4} />}
      {batches.data && (
        <DataTable
          label="Dávky CSV"
          columns={columns}
          rows={batches.data}
          getRowId={(b) => b.id}
          rowLabel={(b) => b.fileName}
          defaultExpanded={batches.data.filter((b) => b.status === 'Failed').map((b) => String(b.id))}
          expandLabel={(b, open) => (open ? `Sbalit ${b.fileName}` : `Detail ${b.fileName}`)}
          renderExpanded={(b) => (
            <div className="flex flex-wrap items-center gap-3">
              {b.status === 'Failed' ? (
                <>
                  <FileWarning aria-hidden size={16} className="shrink-0 text-warn" />
                  <span className="min-w-0 flex-1 text-small text-ink">{b.error ?? 'Dávku se nepodařilo zpracovat.'}</span>
                  {has(P.intakeConfirm) && b.source !== 'Upload' && (
                    <Button size="sm" variant="secondary" icon={RotateCw} data-agent-confirm={`Znovu zpracuje dávku ${b.fileName}.`} onClick={() => retry.mutateAsync(b.id).catch(() => undefined)}>
                      Zkusit znovu
                    </Button>
                  )}
                </>
              ) : (
                <span className="text-small text-muted">
                  Načteno {b.rowsRead} řádků, přijato {b.rowsAccepted}
                  {b.rowsRead !== b.rowsAccepted && ` (${b.rowsRead - b.rowsAccepted} vynecháno)`}.
                </span>
              )}
            </div>
          )}
          empty={
            <EmptyState
              icon={Inbox}
              title="Zatím žádné dávky"
              hint={
                canUpload
                  ? 'Nahrajte CSV nebo ho přetáhněte na stránku. Soubory ze složky CT se zpracují samy.'
                  : 'Soubory ze složky CT se zpracují samy, jakmile se tam objeví.'
              }
            />
          }
        />
      )}
    </CsvBatchesCard>
  )
}
