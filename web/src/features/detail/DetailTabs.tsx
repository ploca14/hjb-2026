import { useQuery } from '@tanstack/react-query'
import { Tabs, TabsIndicator, TabsList, TabsPanel, TabsTab } from '@ui-sdk/react/tabs'
import { api, unwrap, type Schemas } from '../../app/api'
import { DataTable, type DataTableColumn } from '../../components/table/DataTable'
import { Pill, type PillTone } from '../../components/ui/Pill'
import type { ReactNode } from 'react'
import { useHasPermission } from '../../app/auth'
import { P } from '../../app/permissions'
import { cn } from '../../lib/cn'
import { formatDateTime } from '../../ui/format'
import { ErrorBox, Loading } from '../../ui/States'
import { channelLabel } from '../admin/outbox'
import type { SeriesDetail } from '../series/queries'
import { Card } from './Card'

type HistoryEntry = NonNullable<Awaited<ReturnType<typeof fetchHistory>>>[number]
type OutboxMessage = Schemas['OutboxMessageDto']

const fetchHistory = (id: number) => unwrap(api.GET('/api/series/{id}/history', { params: { path: { id } } }))

const tabClass = cn(
  'relative z-10 inline-flex h-12 shrink-0 cursor-pointer items-center gap-2 border-0 bg-transparent px-3 text-body font-medium text-muted outline-none',
  // `scale` too, so the global 0.97 press eases instead of snapping.
  'transition-[color,scale] duration-150 ease-(--ease-out) hover:text-ink data-selected:text-ink motion-reduce:transition-none motion-reduce:active:scale-100',
  'focus-visible:rounded-sm focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ink',
)

/** The count keeps its place while loading (an invisible 0), so the tabs don't shift when it arrives. */
const count = (n: number | undefined) => (
  <span className="min-w-5 rounded-full bg-subtle px-1.5 text-center text-caption tabular-nums text-muted">
    {n ?? <span className="invisible">0</span>}
  </span>
)

export type DetailTab = 'overview' | 'courses' | 'history' | 'integration'

/**
 * Everything that isn't the step on turn: Přehled (steps and dates), Kurzy, Historie and, for those who manage the
 * outbox, Integrační log. The page owns the tab, so the patient tree can open a course.
 */
export function DetailTabs({
  s,
  tab,
  onTabChange,
  overview,
  courses,
}: {
  s: SeriesDetail
  tab: DetailTab
  onTabChange: (tab: DetailTab) => void
  overview: ReactNode
  courses: ReactNode
}) {
  const has = useHasPermission()
  // The log is for whoever runs the integrations (admin), not the clinical roles, which can read the outbox too.
  const showLog = has(P.outboxManage)
  const history = useQuery({ queryKey: ['history', s.id], queryFn: () => fetchHistory(s.id) })
  const integration = useQuery({
    enabled: showLog,
    queryKey: ['integration-log', s.id],
    queryFn: () => unwrap(api.GET('/api/series/{id}/integration-log', { params: { path: { id: s.id } } })),
    refetchInterval: tab === 'integration' ? 5000 : false,
  })
  const failing = integration.data?.filter((m) => m.status === 'Failed' || m.status === 'Dead').length ?? 0
  const value = tab === 'integration' && !showLog ? 'overview' : tab

  return (
    <Card id="detail-tabs" aria-label={`Série ${s.code}`} className="scroll-mt-6">
      <Tabs value={value} onValueChange={(v) => v && onTabChange(v as DetailTab)}>
        <TabsList aria-label={`Série ${s.code}`} className="relative flex gap-1 border-b border-line px-3">
          <TabsTab value="overview" className={tabClass}>
            Přehled
          </TabsTab>
          <TabsTab value="courses" className={tabClass}>
            Kurzy {count(s.courses.length)}
          </TabsTab>
          <TabsTab value="history" className={tabClass}>
            Historie {count(history.data?.length)}
          </TabsTab>
          {showLog && (
            <TabsTab value="integration" className={tabClass}>
              Integrační log {count(integration.data?.length)}
              {failing > 0 && <span aria-label={`${failing} chyb`} className="size-2 rounded-full bg-warn" />}
            </TabsTab>
          )}
          <TabsIndicator
            className={cn(
              'absolute -bottom-px left-(--active-tab-left) h-0.5 w-(--active-tab-width) rounded-full bg-ink',
              // It moves between tabs while on screen: ease-in-out-cubic, not an entrance curve.
              'transition-[left,width] duration-200 ease-[cubic-bezier(0.645,0.045,0.355,1)] data-[activation-direction=none]:transition-none motion-reduce:transition-none',
            )}
          />
        </TabsList>
        <TabsPanel value="overview" className="outline-none">
          {overview}
        </TabsPanel>
        <TabsPanel value="courses" className="outline-none">
          {courses}
        </TabsPanel>
        <TabsPanel value="history" className="p-3 outline-none">
          {history.isLoading && <Loading />}
          {history.error && <ErrorBox error={history.error} />}
          {history.data && <HistoryTable rows={history.data} />}
        </TabsPanel>
        {showLog && (
          <TabsPanel value="integration" className="p-3 outline-none">
            {integration.isLoading && <Loading />}
            {integration.error && <ErrorBox error={integration.error} />}
            {integration.data && <IntegrationTable rows={integration.data} />}
          </TabsPanel>
        )}
      </Tabs>
    </Card>
  )
}

const emptyRow = (text: string) => <p className="m-0 px-4 py-6 text-center text-body text-muted">{text}</p>

const historyColumns: DataTableColumn<HistoryEntry>[] = [
  {
    id: 'at',
    header: 'Kdy',
    width: '10rem',
    sortValue: (e) => e.occurredAt,
    text: (e) => formatDateTime(e.occurredAt),
    cell: (e) => <span className="tabular-nums text-muted">{formatDateTime(e.occurredAt)}</span>,
  },
  {
    id: 'summary',
    header: 'Změna',
    text: (e) => e.summary,
    className: 'whitespace-normal',
    cell: (e) => (
      <div className="py-2">
        <div>{e.summary}</div>
        {e.changes.length > 0 && (
          <ul className="m-0 mt-0.5 list-none p-0 text-caption text-muted">
            {e.changes.map((c) => (
              <li key={c.field}>
                {c.field}: {c.old ?? '–'} → <span className="text-ink">{c.new ?? '–'}</span>
              </li>
            ))}
          </ul>
        )}
        {e.reason && <div className="mt-0.5 text-caption text-muted">Důvod: {e.reason}</div>}
      </div>
    ),
  },
  { id: 'actor', header: 'Kdo', width: '12rem', sortValue: (e) => e.actor, cell: (e) => e.actor },
]

function HistoryTable({ rows }: { rows: HistoryEntry[] }) {
  return (
    <DataTable
      label="Historie změn"
      columns={historyColumns}
      rows={rows}
      getRowId={(e) => e.id}
      rowLabel={(e) => `${formatDateTime(e.occurredAt)} ${e.summary}`}
      defaultSort={{ column: 'at', direction: 'desc' }}
      maxHeight="28rem"
      empty={emptyRow('Bez záznamů.')}
    />
  )
}

const outboxLook: Record<Schemas['OutboxStatus'], [string, PillTone]> = {
  Sent: ['Odesláno', 'ok'],
  Pending: ['Čeká', 'info'],
  Failed: ['Chyba – opakuje se', 'warn'],
  Dead: ['Neodesláno', 'warn'],
}

const integrationColumns: DataTableColumn<OutboxMessage>[] = [
  {
    id: 'at',
    header: 'Kdy',
    width: '10rem',
    sortValue: (m) => m.sentAt ?? m.createdAt,
    text: (m) => formatDateTime(m.sentAt ?? m.createdAt),
    cell: (m) => <span className="tabular-nums text-muted">{formatDateTime(m.sentAt ?? m.createdAt)}</span>,
  },
  { id: 'channel', header: 'Kanál', width: '8rem', sortValue: (m) => channelLabel[m.channel], cell: (m) => channelLabel[m.channel] },
  {
    id: 'status',
    header: 'Stav',
    width: '11rem',
    sortValue: (m) => outboxLook[m.status][0],
    cell: (m) => <Pill tone={outboxLook[m.status][1]}>{outboxLook[m.status][0]}</Pill>,
  },
  {
    id: 'summary',
    header: 'Zpráva',
    className: 'whitespace-normal',
    text: (m) => m.summary,
    cell: (m) => (
      <div className="py-2">
        <div>{m.summary}</div>
        {m.lastError && m.status !== 'Sent' && <div className="mt-0.5 text-caption text-warn">{m.lastError}</div>}
      </div>
    ),
  },
  { id: 'attempts', header: 'Pokusy', width: '6rem', align: 'end', sortValue: (m) => m.attempts, cell: (m) => <span className="tabular-nums">{m.attempts}</span> },
]

function IntegrationTable({ rows }: { rows: OutboxMessage[] }) {
  return (
    <DataTable
      label="Integrační log (ARIA a e-maily)"
      columns={integrationColumns}
      rows={rows}
      getRowId={(m) => m.id}
      rowLabel={(m) => `${channelLabel[m.channel]} ${outboxLook[m.status][0]}: ${m.summary}`}
      defaultSort={{ column: 'at', direction: 'desc' }}
      isRowLate={(m) => m.status === 'Failed' || m.status === 'Dead'}
      maxHeight="28rem"
      empty={emptyRow('Žádné odchozí zprávy.')}
    />
  )
}
