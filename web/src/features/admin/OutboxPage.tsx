import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowRight, CalendarClock, Mail, RotateCw } from 'lucide-react'
import { useState } from 'react'
import { useUrlState } from '../../lib/useUrlState'
import { api, unwrap, type Schemas } from '../../app/api'
import { useHasPermission } from '../../app/auth'
import { P } from '../../app/permissions'
import { PageHeader } from '../../components/shell/PageHeader'
import { DataTable, type DataTableColumn } from '../../components/table/DataTable'
import { Button } from '../../components/ui/Button'
import { ButtonLink } from '../../components/ui/ButtonLink'
import { FilterChips } from '../../components/ui/FilterChips'
import { toast } from '../../components/ui/toast'
import { formatDateTime } from '../../ui/format'
import { BATCH_FILE_HINT, channelLabel, DEAD_HINT, outboxStatusLabel } from './outbox'
import { OutboxStatusBadge } from './outboxBits'
import { EmptyState, ErrorNotice, TableSkeleton } from './pageKit'
import { toastError } from './toastError'

type Message = Schemas['OutboxMessageDto']
type StatusFilter = Schemas['OutboxStatus'] | 'all'
type ChannelFilter = Schemas['OutboxChannel'] | 'all'

const columns: DataTableColumn<Message>[] = [
  {
    id: 'created',
    header: 'Vytvořeno',
    sortValue: (m) => m.createdAt,
    text: (m) => formatDateTime(m.createdAt),
    cell: (m) => <span className="tabular-nums">{formatDateTime(m.createdAt)}</span>,
  },
  { id: 'channel', header: 'Kanál', sortValue: (m) => channelLabel[m.channel], cell: (m) => channelLabel[m.channel] },
  {
    id: 'summary',
    header: 'Zpráva',
    className: 'w-full',
    sortValue: (m) => m.summary,
    text: (m) => `${m.summary} (${m.messageType})`,
    cellTitle: (m) => m.summary,
    cell: (m) => (
      <div className="flex max-w-[36rem] flex-col leading-tight">
        <span className="truncate">{m.summary}</span>
        <span className="truncate text-caption text-muted">{m.messageType}</span>
      </div>
    ),
  },
  {
    id: 'status',
    header: 'Stav',
    sortValue: (m) => m.status,
    text: (m) => outboxStatusLabel[m.status][0],
    cell: (m) => <OutboxStatusBadge status={m.status} />,
  },
  {
    id: 'attempts',
    header: 'Pokusy',
    headerHint: 'Kolikrát se systém pokusil zprávu odeslat.',
    align: 'end',
    sortValue: (m) => m.attempts, cell: (m) => <span className="tabular-nums">{m.attempts}</span> },
]

export function OutboxPage() {
  const has = useHasPermission()
  const qc = useQueryClient()
  const [status, setStatus] = useUrlState<StatusFilter>('f', 'all', ['all', 'Pending', 'Sent', 'Failed', 'Dead'])
  const [channel, setChannel] = useUrlState<ChannelFilter>('kanal', 'all', ['all', 'AriaApi', 'AriaBatchFile', 'Email'])
  const [expanded, setExpanded] = useState<string[]>([])
  const query = { status: status === 'all' ? undefined : status, channel: channel === 'all' ? undefined : channel, take: 200 }
  const list = useQuery({
    queryKey: ['outbox', query.status, query.channel],
    queryFn: () => unwrap(api.GET('/api/outbox', { params: { query } })),
    refetchInterval: 3000,
  })
  const retry = useMutation({
    mutationFn: (id: number) => unwrap(api.POST('/api/outbox/{id}/retry', { params: { path: { id } } })),
    onSuccess: () => {
      toast({ title: 'Zpráva je znovu ve frontě', tone: 'ok' })
      qc.invalidateQueries({ queryKey: ['outbox'] })
    },
    onError: (e) => toastError('Zprávu se nepodařilo zařadit', e),
  })
  const job = useMutation({
    mutationFn: () => unwrap(api.POST('/api/admin/jobs/deadline-check')),
    onSuccess: (res) => {
      toast({ title: `Kontrola termínů: ${res.lateSteps} zmeškaných kroků, ${res.notificationsCreated} nových upozornění, ${res.emailsQueued} souhrnných e-mailů.`, tone: 'ok' })
      qc.invalidateQueries({ queryKey: ['outbox'] })
    },
    onError: (e) => toastError('Kontrola termínů selhala', e),
  })
  const toggle = (id: string) => setExpanded((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]))

  return (
    <>
      <PageHeader
        title="Odchozí zprávy"
        subtitle="ARIA (REST a dávkové soubory) a e-maily; obnovuje se každé 3 s"
        actions={
          has(P.jobsRun) && (
            <Button variant="secondary" icon={CalendarClock} data-agent-confirm="Spustí kontrolu termínů a rozešle upozornění na zmeškané kroky." onClick={() => job.mutateAsync().catch(() => undefined)}>
              Spustit kontrolu termínů
            </Button>
          )
        }
      />
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
          <FilterChips
            label="Stav zprávy"
            value={status}
            onValueChange={setStatus}
            options={[
              { value: 'all', label: 'Vše' },
              { value: 'Pending', label: 'Čeká' },
              { value: 'Sent', label: 'Odesláno' },
              { value: 'Failed', label: 'Chyba' },
              { value: 'Dead', label: 'Neodesláno', hint: DEAD_HINT },
            ]}
          />
          <span aria-hidden className="hidden h-5 w-px bg-line sm:block" />
          <FilterChips
            label="Kanál"
            value={channel}
            onValueChange={setChannel}
            options={[
              { value: 'all', label: 'Všechny kanály' },
              { value: 'AriaApi', label: 'ARIA REST' },
              { value: 'AriaBatchFile', label: 'ARIA soubor', hint: BATCH_FILE_HINT },
              { value: 'Email', label: 'E-mail' },
            ]}
          />
        </div>
        {list.error && <ErrorNotice error={list.error} />}
        {list.isLoading && <TableSkeleton cols={5} />}
        {list.data && (
          <DataTable
            label="Odchozí zprávy"
            columns={columns}
            rows={list.data}
            getRowId={(m) => m.id}
            rowLabel={(m) => `${channelLabel[m.channel]} ${m.messageType}: ${m.summary}`}
            expanded={expanded}
            onExpandedChange={(ids) => setExpanded(ids)}
            onOpenRow={(m) => toggle(String(m.id))}
            maxHeight="calc(100dvh - 15rem)"
            expandLabel={(m, open) => (open ? `Skrýt obsah zprávy ${m.id}` : `Obsah zprávy ${m.id}`)}
            renderExpanded={(m) => (
              <MessageDetail message={m} canRetry={has(P.outboxManage)} onRetry={() => retry.mutateAsync(m.id).catch(() => undefined)} />
            )}
            empty={<EmptyState icon={Mail} title="Žádné zprávy" hint="Zprávy pro ARIA a e-maily vznikají při změnách kroků sérií." />}
          />
        )}
        {!!list.data?.length && <p className="m-0 text-caption text-muted">Kliknutím na řádek zobrazíte obsah zprávy a chybu.</p>}
      </div>
    </>
  )
}

function MessageDetail({ message: m, canRetry, onRetry }: { message: Message; canRetry: boolean; onRetry: () => Promise<unknown> }) {
  return (
    <div className="flex flex-col gap-3 py-1 whitespace-normal">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-small text-muted">
        <span>
          Typ: <span className="font-mono text-ink">{m.messageType}</span>
        </span>
        {m.sentAt && <span>Odesláno {formatDateTime(m.sentAt)}</span>}
        {m.nextAttemptAt && m.status === 'Failed' && <span>Další pokus {formatDateTime(m.nextAttemptAt)}</span>}
        <span className="ml-auto flex flex-wrap items-center gap-2">
          {m.seriesId && (
            <ButtonLink size="sm" to="/series/$id" params={{ id: String(m.seriesId) }}>
              Otevřít sérii
              <ArrowRight aria-hidden size={14} />
            </ButtonLink>
          )}
          {canRetry && (m.status === 'Failed' || m.status === 'Dead') && (
            <Button size="sm" icon={RotateCw} onClick={onRetry} data-agent-confirm="Znovu odešle tuto zprávu.">
              Odeslat znovu
            </Button>
          )}
        </span>
      </div>
      {m.lastError && m.status !== 'Sent' && (
        <p className="m-0 rounded-md bg-warn-bg px-3 py-2 text-small text-ink">
          <span className="font-semibold">Chyba: </span>
          {m.lastError}
        </p>
      )}
      <pre className="m-0 max-h-64 overflow-auto rounded-md border border-line bg-surface p-3 font-mono text-caption break-all whitespace-pre-wrap text-ink-2">
        {prettyJson(m.payload)}
      </pre>
    </div>
  )
}

function prettyJson(s: string) {
  try {
    return JSON.stringify(JSON.parse(s), null, 2)
  } catch {
    return s
  }
}
