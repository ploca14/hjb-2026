import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Link } from '@tanstack/react-router'
import { api, unwrap, type Schemas } from '../../app/api'
import { Badge } from '../../ui/Badge'
import { Button } from '../../ui/Button'
import { Card } from '../../ui/Card'
import { Chip } from '../../ui/Chip'
import { formatDateTime } from '../../ui/format'
import { inputClass } from '../../ui/inputs'
import { PageHeader } from '../../ui/PageHeader'
import { Empty, ErrorBox, Loading } from '../../ui/States'
import { errorText } from '../../ui/errors'

type Status = Schemas['DataIssueStatus']

export function DataIssuesPage() {
  const [status, setStatus] = useState<Status | undefined>('Open')
  const issues = useQuery({
    queryKey: ['data-issues', status],
    queryFn: () => unwrap(api.GET('/api/data-issues', { params: { query: { status } } })),
  })
  return (
    <div>
      <PageHeader title="Datové chyby" subtitle="Řádky z Accessu, které porušují pravidla nové databáze" />
      <MigrationReport />
      <div className="mb-3 flex flex-wrap gap-1.5">
        {([['Open', 'Otevřené'], ['Resolved', 'Vyřešené'], [undefined, 'Vše']] as const).map(([v, l]) => (
          <Chip key={l} active={status === v} onClick={() => setStatus(v)}>
            {l}
          </Chip>
        ))}
      </div>
      {issues.error && <ErrorBox error={issues.error} />}
      {issues.isLoading && <Loading />}
      {issues.data && (
        <div className="overflow-x-auto rounded-lg border border-line bg-white">
          <table className="w-full min-w-[48rem] text-sm">
            <thead className="border-b border-line bg-canvas text-left text-xs uppercase tracking-wide text-muted">
              <tr>
                <th className="px-3 py-2">Pravidlo</th>
                <th className="px-2 py-2">Záznam</th>
                <th className="px-2 py-2">Popis</th>
                <th className="px-2 py-2">Stav</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody>
              {issues.data.length === 0 && (
                <tr>
                  <td colSpan={5}>
                    <Empty>Žádné datové chyby.</Empty>
                  </td>
                </tr>
              )}
              {issues.data.map((d) => (
                <IssueRow key={d.id} d={d} />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

function IssueRow({ d }: { d: Schemas['DataIssueDto'] }) {
  const qc = useQueryClient()
  const [open, setOpen] = useState(false)
  const [note, setNote] = useState('')
  const resolve = useMutation({
    mutationFn: () => unwrap(api.POST('/api/data-issues/{id}/resolve', { params: { path: { id: d.id } }, body: { note: note || null } })),
    onSuccess: () => {
      setOpen(false)
      qc.invalidateQueries({ queryKey: ['data-issues'] })
      qc.invalidateQueries({ queryKey: ['series'] })
    },
  })
  return (
    <>
      <tr className="border-b border-line last:border-b-0">
        <td className="px-3 py-2">
          <div className="font-bold">{d.ruleDisplayName}</div>
          <div className="font-mono text-xs text-muted">{d.rule}</div>
        </td>
        <td className="px-2 py-2">
          {d.seriesId ? (
            <Link className="text-action hover:underline" to="/series/$id" params={{ id: String(d.seriesId) }}>
              {d.entityLabel}
            </Link>
          ) : (
            d.entityLabel
          )}
          <div className="text-xs text-muted">
            {d.entityType} #{d.entityId}
          </div>
        </td>
        <td className="px-2 py-2">{d.detail}</td>
        <td className="px-2 py-2">
          {d.status === 'Open' ? <Badge tone="warn">otevřená</Badge> : <Badge tone="ok">vyřešená</Badge>}
          {d.resolvedAt && (
            <div className="text-xs text-muted">
              {formatDateTime(d.resolvedAt)} {d.resolvedByName}
              {d.resolutionNote && ` – ${d.resolutionNote}`}
            </div>
          )}
        </td>
        <td className="px-3 py-2 text-right">
          {d.status === 'Open' && !open && (
            <Button variant="secondary" className="px-3 py-1" onClick={() => setOpen(true)}>
              Vyřešit
            </Button>
          )}
        </td>
      </tr>
      {open && (
        <tr className="border-b border-line bg-canvas">
          <td colSpan={5} className="px-3 py-2">
            <form
              className="flex flex-wrap items-center gap-2"
              onSubmit={(e) => {
                e.preventDefault()
                resolve.mutate()
              }}
            >
              <input className={`${inputClass} w-full sm:w-96`} autoFocus placeholder="Poznámka k řešení (např. přečíslováno na C1.2)" value={note} onChange={(e) => setNote(e.target.value)} />
              <Button type="submit" className="px-3 py-1" disabled={resolve.isPending}>
                Označit jako vyřešené
              </Button>
              <Button type="button" variant="ghost" className="px-3 py-1" onClick={() => setOpen(false)}>
                Zrušit
              </Button>
              {resolve.error && <span className="text-sm text-warn">{errorText(resolve.error)}</span>}
            </form>
          </td>
        </tr>
      )}
    </>
  )
}

function MigrationReport() {
  const { data, error } = useQuery({ queryKey: ['migration-report'], queryFn: () => unwrap(api.GET('/api/admin/migration-report')) })
  if (error) return <div className="mb-4"><ErrorBox error={error} /></div>
  if (!data) return null
  return (
    <Card className="mb-4">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <h2 className="font-bold">Migrace z Accessu</h2>
        {data.succeeded ? <Badge tone="ok">úspěšná</Badge> : <Badge tone="warn">selhala</Badge>}
        <span className="text-xs text-muted">běh #{data.runId} · {formatDateTime(data.startedAt)}</span>
      </div>
      <div className="grid gap-4 md:grid-cols-3">
        <div>
          <h3 className="mb-1 text-xs font-bold uppercase tracking-wide text-muted">Tabulky (načteno → zapsáno)</h3>
          <ul className="text-sm">
            {data.tables.map((t) => (
              <li key={t.table} className="flex justify-between gap-2 tabular-nums">
                <span>
                  {t.legacyTable} → {t.table}
                </span>
                <span className={t.rowsRead !== t.rowsWritten ? 'font-bold text-warn' : ''}>
                  {t.rowsRead} → {t.rowsWritten}
                </span>
              </li>
            ))}
          </ul>
        </div>
        <div>
          <h3 className="mb-1 text-xs font-bold uppercase tracking-wide text-muted">Datové chyby podle pravidla</h3>
          <ul className="text-sm">
            {data.issuesByRule.map((r) => (
              <li key={r.rule} className="flex justify-between gap-2">
                <span>{r.displayName}</span>
                <b className="tabular-nums text-warn">{r.count}</b>
              </li>
            ))}
          </ul>
        </div>
        <div>
          <h3 className="mb-1 text-xs font-bold uppercase tracking-wide text-muted">Pozorování (povolené vzorce)</h3>
          <ul className="text-sm">
            {data.observations.map((r) => (
              <li key={r.rule} className="flex justify-between gap-2">
                <span>{r.displayName}</span>
                <b className="tabular-nums">{r.count}</b>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </Card>
  )
}
