import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowRight, CircleCheck, Database } from 'lucide-react'
import { useState } from 'react'
import { useUrlState } from '../../lib/useUrlState'
import { api, unwrap, type Schemas } from '../../app/api'
import { usePilotStatus } from '../../app/pilot'
import { PageHeader } from '../../components/shell/PageHeader'
import { DataTable, type DataTableColumn } from '../../components/table/DataTable'
import { Button } from '../../components/ui/Button'
import { ButtonLink } from '../../components/ui/ButtonLink'
import { Field, FieldLabel, TextInput } from '../../components/ui/Field'
import { FilterChips } from '../../components/ui/FilterChips'
import { InfoHint } from '../../components/ui/InfoHint'
import { Pill } from '../../components/ui/Pill'
import { toast } from '../../components/ui/toast'
import { formatDateTime } from '../../ui/format'
import { BlockSkeleton, Card, EmptyState, ErrorNotice, TableSkeleton } from './pageKit'
import { toastError } from './toastError'

type Issue = Schemas['DataIssueDto']
type StatusFilter = Schemas['DataIssueStatus'] | 'all'

const columns: DataTableColumn<Issue>[] = [
  {
    id: 'rule',
    header: 'Pravidlo',
    sortValue: (d) => d.ruleDisplayName,
    cell: (d) => (
      <div className="flex flex-col leading-tight">
        <span className="font-semibold">{d.ruleDisplayName}</span>
        <span className="font-mono text-caption text-muted">{d.rule}</span>
      </div>
    ),
  },
  {
    id: 'entity',
    header: 'Záznam',
    sortValue: (d) => d.entityLabel,
    text: (d) => `${d.entityLabel} (${d.entityType} #${d.entityId})`,
    cell: (d) => (
      <div className="flex flex-col leading-tight">
        <span>{d.entityLabel}</span>
        <span className="text-caption text-muted">
          {d.entityType} #{d.entityId}
        </span>
      </div>
    ),
  },
  {
    id: 'detail',
    header: 'Popis',
    text: (d) => d.detail,
    className: 'w-full',
    cellTitle: (d) => d.detail,
    cell: (d) => <span className="block max-w-[32rem] truncate whitespace-nowrap">{d.detail}</span>,
  },
  {
    id: 'status',
    header: 'Stav',
    sortValue: (d) => d.status,
    text: (d) => (d.status === 'Open' ? 'otevřená' : 'vyřešená'),
    cell: (d) => (d.status === 'Open' ? <Pill tone="warn">otevřená</Pill> : <Pill tone="ok">vyřešená</Pill>),
  },
]

export function DataIssuesPage() {
  const { data: pilot } = usePilotStatus()
  const [filter, setFilter] = useUrlState<StatusFilter>('f', 'Open', ['Open', 'Resolved', 'all'])
  const [expanded, setExpanded] = useState<string[]>([])
  const status = filter === 'all' ? undefined : filter
  const issues = useQuery({
    queryKey: ['data-issues', status],
    queryFn: () => unwrap(api.GET('/api/data-issues', { params: { query: { status } } })),
  })
  const toggle = (id: string) => setExpanded((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]))

  return (
    <>
      <PageHeader
        title="Datové chyby"
        subtitle={
          <>
            {pilot?.isMirror ? 'Údaje z Accessu, které vyžadují opravu' : 'Řádky z Accessu, které porušují pravidla nové databáze'}{' '}
            <InfoHint label="Datová chyba" side="bottom" align="start">
              {pilot?.isMirror
                ? 'Některé údaje se nedají převzít. Opravte je v Accessu a načtěte soubor znovu.'
                : 'Datová chyba = řádek z Accessu, který porušuje pravidlo nové databáze. Série je dál vidět, ale chyba se musí vyřešit.'}
            </InfoHint>
          </>
        }
      />
      <div className="flex flex-col gap-5">
        {!pilot?.isMirror && <MigrationReport />}
        <div className="flex flex-col gap-3">
          <FilterChips
            label="Stav chyb"
            value={filter}
            onValueChange={(v) => {
              setFilter(v)
              setExpanded([])
            }}
            options={[
              { value: 'Open', label: 'Otevřené' },
              { value: 'Resolved', label: 'Vyřešené' },
              { value: 'all', label: 'Vše' },
            ]}
          />
          {issues.error && <ErrorNotice error={issues.error} />}
          {issues.isLoading && <TableSkeleton cols={4} />}
          {issues.data && (
            <DataTable
              label="Datové chyby"
              columns={columns}
              rows={issues.data}
              getRowId={(d) => d.id}
              rowLabel={(d) => `${d.ruleDisplayName}: ${d.entityLabel}`}
              expanded={expanded}
              onExpandedChange={(ids) => setExpanded(ids)}
              onOpenRow={(d) => toggle(String(d.id))}
              expandLabel={(d, open) => (open ? `Sbalit ${d.entityLabel}` : !pilot?.isMirror && d.status === 'Open' ? `Vyřešit ${d.entityLabel}` : `Detail ${d.entityLabel}`)}
              renderExpanded={(d) => <IssueDetail d={d} readOnly={!!pilot?.isMirror} onResolved={() => setExpanded((cur) => cur.filter((x) => x !== String(d.id)))} />}
              empty={
                <EmptyState
                  icon={CircleCheck}
                  title={filter === 'Open' ? 'Žádné otevřené datové chyby' : 'Žádné datové chyby'}
                  hint={filter === 'Open' ? 'Všechny řádky z Accessu odpovídají pravidlům, nebo už jsou vyřešené.' : undefined}
                />
              }
            />
          )}
          {!!issues.data?.length && <p className="m-0 text-caption text-muted">{pilot?.isMirror ? 'Chyby opravujte v Accessu.' : 'Kliknutím na řádek zobrazíte detail a chybu vyřešíte.'}</p>}
        </div>
      </div>
    </>
  )
}

function IssueDetail({ d, readOnly, onResolved }: { d: Issue; readOnly: boolean; onResolved: () => void }) {
  const qc = useQueryClient()
  const [note, setNote] = useState('')
  const resolve = useMutation({
    mutationFn: () => unwrap(api.POST('/api/data-issues/{id}/resolve', { params: { path: { id: d.id } }, body: { note: note || null } })),
    onSuccess: () => {
      toast({ title: 'Datová chyba vyřešena', description: `${d.ruleDisplayName}: ${d.entityLabel}`, tone: 'ok' })
      onResolved()
      qc.invalidateQueries({ queryKey: ['data-issues'] })
      qc.invalidateQueries({ queryKey: ['series'] })
    },
    onError: (e) => toastError('Chybu se nepodařilo vyřešit', e),
  })

  return (
    <div className="flex flex-col gap-3 py-1 whitespace-normal">
      {d.detail.length > 80 && <p className="m-0 text-small text-ink">{d.detail}</p>}
      {d.resolvedAt && (
        <p className="m-0 text-small text-muted">
          Vyřešeno {formatDateTime(d.resolvedAt)} {d.resolvedByName}
          {d.resolutionNote && ` – ${d.resolutionNote}`}
        </p>
      )}
      <div className="flex flex-wrap items-end gap-3">
        {!readOnly && d.status === 'Open' && (
          <form
            className="flex min-w-0 flex-1 flex-wrap items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              resolve.mutate()
            }}
          >
            <Field className="w-full max-w-md">
              <FieldLabel>Poznámka k řešení</FieldLabel>
              <TextInput value={note} onValueChange={(v) => setNote(v)} placeholder="např. přečíslováno na C1.2" />
            </Field>
            <Button type="submit" icon={CircleCheck} disabled={resolve.isPending} data-agent-confirm="Označí problém v datech jako vyřešený.">
              Označit jako vyřešené
            </Button>
          </form>
        )}
        {d.seriesId && (
          <ButtonLink to="/series/$id" params={{ id: String(d.seriesId) }}>
            Otevřít sérii
            <ArrowRight aria-hidden size={16} />
          </ButtonLink>
        )}
      </div>
    </div>
  )
}

function MigrationReport() {
  const { data, error, isLoading } = useQuery({ queryKey: ['migration-report'], queryFn: () => unwrap(api.GET('/api/admin/migration-report')) })
  if (error) return <ErrorNotice error={error} />
  if (isLoading) return <BlockSkeleton className="h-52" label="Načítám přehled migrace" />
  if (!data) return null
  const totalIssues = data.issuesByRule.reduce((a, r) => a + r.count, 0)
  return (
    <Card
      title={
        <span className="inline-flex flex-wrap items-center gap-2">
          <Database aria-hidden size={18} className="text-muted" />
          Migrace z Accessu
        </span>
      }
      actions={
        <span className="inline-flex flex-wrap items-center gap-2">
          {data.succeeded ? <Pill tone="ok">úspěšná</Pill> : <Pill tone="warn">selhala</Pill>}
          <span className="text-caption text-muted">
            běh #{data.runId} · {formatDateTime(data.startedAt)}
          </span>
        </span>
      }
    >
      <div className="grid gap-6 md:grid-cols-3">
        <ReportList title="Tabulky (načteno → zapsáno)">
          {data.tables.map((t) => (
            <li key={t.legacyTable} className="flex justify-between gap-2 py-1 tabular-nums">
              <span>
                {t.legacyTable} → {t.table}
              </span>
              <span className={t.rowsRead !== t.rowsWritten ? 'font-semibold text-warn' : 'text-ink-2'}>
                {t.rowsRead} → {t.rowsWritten}
              </span>
            </li>
          ))}
        </ReportList>
        <ReportList title={`Datové chyby podle pravidla (${totalIssues})`}>
          {data.issuesByRule.map((r) => (
            <li key={r.rule} className="flex flex-col gap-1 py-1">
              <span className="flex justify-between gap-2">
                <span>{r.displayName}</span>
                <b className="font-semibold tabular-nums">{r.count}</b>
              </span>
              <span className="block h-1 overflow-hidden rounded-full bg-subtle">
                <span className="block h-full rounded-full bg-warn" style={{ width: `${(r.count / Math.max(1, totalIssues)) * 100}%` }} />
              </span>
            </li>
          ))}
        </ReportList>
        <ReportList title="Pozorování (povolené vzorce)" hint="Neobvyklé, ale povolené vzorce v datech; nic se neopravuje.">
          {data.observations.map((r) => (
            <li key={r.rule} className="flex justify-between gap-2 py-1">
              <span>{r.displayName}</span>
              <b className="font-semibold tabular-nums">{r.count}</b>
            </li>
          ))}
        </ReportList>
      </div>
    </Card>
  )
}

function ReportList({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <h3 className="m-0 mb-2 flex h-4 items-center gap-1 text-label font-semibold text-muted uppercase">
        {title}
        {hint && <InfoHint label={title}>{hint}</InfoHint>}
      </h3>
      <ul className="m-0 list-none divide-y divide-line p-0 text-small">{children}</ul>
    </div>
  )
}
