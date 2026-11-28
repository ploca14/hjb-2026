import { useQuery } from '@tanstack/react-query'
import { Tabs, TabsIndicator, TabsList, TabsPanel, TabsTab } from '@ui-sdk/react/tabs'
import { Plus } from 'lucide-react'
import { useState } from 'react'
import { api, unwrap, type Schemas } from '../../app/api'
import { useHasPermission } from '../../app/auth'
import { P } from '../../app/permissions'
import { DataTable, type DataTableColumn } from '../../components/table/DataTable'
import { Button } from '../../components/ui/Button'
import { Field, FieldLabel, TextInput } from '../../components/ui/Field'
import { Pill, type PillTone } from '../../components/ui/Pill'
import { Select } from '../../components/ui/Select'
import { toast } from '../../components/ui/toast'
import { cn } from '../../lib/cn'
import { errorText } from '../../ui/errors'
import { formatDateTime } from '../../ui/format'
import { ErrorBox, Loading } from '../../ui/States'
import { channelLabel } from '../admin/outbox'
import { useAddCourse, useLookups, type SeriesDetail } from '../series/queries'

type Course = Schemas['CourseDto']
type HistoryEntry = NonNullable<Awaited<ReturnType<typeof fetchHistory>>>[number]
type OutboxMessage = Schemas['OutboxMessageDto']

const fetchHistory = (id: number) => unwrap(api.GET('/api/series/{id}/history', { params: { path: { id } } }))

const tabClass = cn(
  'relative z-10 inline-flex h-10 cursor-pointer items-center gap-2 border-0 bg-transparent px-3 text-body font-medium text-muted outline-none',
  // `scale` too, so the global 0.97 press eases instead of snapping.
  'transition-[color,scale] duration-150 ease-(--ease-out) hover:text-ink data-selected:text-ink motion-reduce:transition-none motion-reduce:active:scale-100',
  'focus-visible:rounded-sm focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ink',
)

const count = (n: number | undefined) =>
  n === undefined ? null : <span className="rounded-full bg-subtle px-1.5 text-caption tabular-nums text-muted">{n}</span>

export function DetailTabs({ s }: { s: SeriesDetail }) {
  const history = useQuery({ queryKey: ['history', s.id], queryFn: () => fetchHistory(s.id) })
  const integration = useQuery({
    queryKey: ['integration-log', s.id],
    queryFn: () => unwrap(api.GET('/api/series/{id}/integration-log', { params: { path: { id: s.id } } })),
    refetchInterval: 5000,
  })
  const failing = integration.data?.filter((m) => m.status === 'Failed' || m.status === 'Dead').length ?? 0

  return (
    <Tabs defaultValue="courses">
      <TabsList aria-label="Podrobnosti série" className="relative flex gap-1 border-b border-line">
        <TabsTab value="courses" className={tabClass}>
          Kurzy {count(s.courses.length)}
        </TabsTab>
        <TabsTab value="history" className={tabClass}>
          Historie {count(history.data?.length)}
        </TabsTab>
        <TabsTab value="integration" className={tabClass}>
          Integrační log {count(integration.data?.length)}
          {failing > 0 && <span aria-label={`${failing} chyb`} className="size-2 rounded-full bg-warn" />}
        </TabsTab>
        <TabsIndicator
          className={cn(
            'absolute -bottom-px left-(--active-tab-left) h-0.5 w-(--active-tab-width) rounded-full bg-ink',
            // It moves between tabs while on screen: ease-in-out-cubic, not an entrance curve.
            'transition-[left,width] duration-200 ease-[cubic-bezier(0.645,0.045,0.355,1)] data-[activation-direction=none]:transition-none motion-reduce:transition-none',
          )}
        />
      </TabsList>
      <TabsPanel value="courses" className="pt-4 outline-none">
        <CoursesPanel s={s} />
      </TabsPanel>
      <TabsPanel value="history" className="pt-4 outline-none">
        {history.isLoading && <Loading />}
        {history.error && <ErrorBox error={history.error} />}
        {history.data && <HistoryTable rows={history.data} />}
      </TabsPanel>
      <TabsPanel value="integration" className="pt-4 outline-none">
        {integration.isLoading && <Loading />}
        {integration.error && <ErrorBox error={integration.error} />}
        {integration.data && <IntegrationTable rows={integration.data} />}
      </TabsPanel>
    </Tabs>
  )
}

const emptyRow = (text: string) => <p className="m-0 px-4 py-6 text-center text-body text-muted">{text}</p>

const yesNo = (yes: boolean, label = yes ? 'ano' : 'ne') => <Pill tone={yes ? 'ok' : 'outline'}>{label}</Pill>

const courseColumns: DataTableColumn<Course>[] = [
  {
    id: 'code',
    header: 'Kurz',
    sortValue: (c) => c.number,
    text: (c) => c.code,
    cell: (c) => (
      <span className="inline-flex items-center gap-2">
        <span className="font-semibold">{c.code}</span>
        {c.legacyCode && c.legacyCode !== c.code && <span className="text-caption text-muted">Access {c.legacyCode}</span>}
        {c.hasOpenDataIssue && <Pill tone="caution">datová chyba</Pill>}
        {!c.isActive && <Pill tone="neutral">neaktivní</Pill>}
      </span>
    ),
  },
  { id: 'site', header: 'Lokalita', sortValue: (c) => c.siteName, cell: (c) => c.siteName ?? '–' },
  { id: 'technique', header: 'Technika', sortValue: (c) => c.techniqueName, cell: (c) => c.techniqueName ?? '–' },
  { id: 'machine', header: 'Přístroj', sortValue: (c) => c.machineName, cell: (c) => c.machineName ?? '–' },
  { id: 'planned', header: 'Naplánováno', text: (c) => (c.isPlanned ? 'ano' : 'ne'), cell: (c) => yesNo(c.isPlanned) },
  {
    id: 'verified',
    header: 'Ověřeno',
    text: (c) => (!c.requiresVerification ? 'nevyžaduje' : c.isVerified ? 'ano' : 'ne'),
    cell: (c) => (c.requiresVerification ? yesNo(c.isVerified) : <Pill tone="neutral">nevyžaduje</Pill>),
  },
]

function CoursesPanel({ s }: { s: SeriesDetail }) {
  const has = useHasPermission()
  const [adding, setAdding] = useState(false)
  return (
    <div className="flex flex-col gap-3">
      {has(P.seriesEdit) && !adding && (
        <div className="flex justify-end">
          <Button variant="secondary" size="sm" icon={Plus} onClick={() => setAdding(true)}>
            Přidat kurz
          </Button>
        </div>
      )}
      {adding && <AddCourseForm s={s} onDone={() => setAdding(false)} />}
      <DataTable
        label="Kurzy série"
        columns={courseColumns}
        rows={s.courses}
        getRowId={(c) => c.id}
        rowLabel={(c) => c.code}
        rowClassName={(c) => (c.isActive ? undefined : 'text-muted [&_td]:text-muted')}
        empty={emptyRow('Série zatím nemá žádný kurz.')}
      />
    </div>
  )
}

function AddCourseForm({ s, onDone }: { s: SeriesDetail; onDone: () => void }) {
  const { data: lookups } = useLookups()
  const add = useAddCourse()
  const [number, setNumber] = useState('')
  const [ids, setIds] = useState<{ siteId: string | null; techniqueId: string | null; machineId: string | null }>({
    siteId: null,
    techniqueId: null,
    machineId: null,
  })
  const num = (v: string | null) => (v ? Number(v) : null)
  const options = (items: { id: number; name: string; isActive: boolean }[] | undefined) =>
    (items ?? []).filter((i) => i.isActive).map((i) => ({ value: String(i.id), label: i.name }))
  const pick = (key: keyof typeof ids, label: string, items: ReturnType<typeof options>) => (
    <Field className="w-48">
      <FieldLabel>{label}</FieldLabel>
      <Select size="md" placeholder="–" options={items} value={ids[key]} onValueChange={(v) => setIds({ ...ids, [key]: v })} />
    </Field>
  )
  const save = () =>
    add
      .mutateAsync({
        id: s.id,
        body: { number: num(number), siteId: num(ids.siteId), techniqueId: num(ids.techniqueId), machineId: num(ids.machineId), note: null },
      })
      .then(
        (d) => {
          toast({ title: 'Kurz přidán', description: d.courses.at(-1)?.code, tone: 'ok' })
          onDone()
        },
        (e) => toast({ title: 'Kurz se nepodařilo přidat', description: errorText(e), tone: 'warn' }),
      )
  return (
    <form
      onSubmit={(e) => e.preventDefault()}
      className="flex flex-wrap items-end gap-3 rounded-lg border border-line bg-canvas p-4"
    >
      <Field className="w-36">
        <FieldLabel>Číslo kurzu</FieldLabel>
        <div className="flex items-center gap-1.5 text-body text-muted">
          C{s.number}.
          <TextInput inputMode="numeric" placeholder="další" value={number} onValueChange={(v) => setNumber(String(v).replace(/\D/g, ''))} />
        </div>
      </Field>
      {pick('siteId', 'Lokalita', options(lookups?.sites))}
      {pick('techniqueId', 'Technika', options(lookups?.techniques))}
      {pick('machineId', 'Přístroj', options(lookups?.machines))}
      <div className="ml-auto flex gap-2">
        <Button type="button" variant="ghost" onClick={onDone}>
          Zrušit
        </Button>
        <Button type="submit" onClick={save}>
          Uložit kurz
        </Button>
      </div>
    </form>
  )
}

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
