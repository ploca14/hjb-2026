import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Fragment, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { api, unwrap, type Schemas } from '../../app/api'
import { useHasPermission } from '../../app/auth'
import { P } from '../../app/permissions'
import { Button } from '../../ui/Button'
import { Chip } from '../../ui/Chip'
import { formatDateTime } from '../../ui/format'
import { PageHeader } from '../../ui/PageHeader'
import { Empty, ErrorBox, Loading } from '../../ui/States'
import { channelLabel } from './outbox'
import { OutboxStatusBadge } from './outboxBits'

type Status = Schemas['OutboxStatus']
type Channel = Schemas['OutboxChannel']

export function OutboxPage() {
  const has = useHasPermission()
  const qc = useQueryClient()
  const [status, setStatus] = useState<Status | undefined>()
  const [channel, setChannel] = useState<Channel | undefined>()
  const [expanded, setExpanded] = useState<number | null>(null)
  const list = useQuery({
    queryKey: ['outbox', status, channel],
    queryFn: () => unwrap(api.GET('/api/outbox', { params: { query: { status, channel, take: 200 } } })),
    refetchInterval: 3000,
  })
  const retry = useMutation({
    mutationFn: (id: number) => unwrap(api.POST('/api/outbox/{id}/retry', { params: { path: { id } } })),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['outbox'] }),
  })
  const job = useMutation({ mutationFn: () => unwrap(api.POST('/api/admin/jobs/deadline-check')), onSuccess: () => qc.invalidateQueries({ queryKey: ['outbox'] }) })

  return (
    <div>
      <PageHeader
        title="Odchozí zprávy"
        subtitle="ARIA (REST a dávkové soubory) a e-maily; obnovuje se každé 3 s"
        actions={
          has(P.jobsRun) && (
            <Button variant="secondary" onClick={() => job.mutate()} disabled={job.isPending}>
              Spustit kontrolu termínů
            </Button>
          )
        }
      />
      {job.data && <div className="mb-3 rounded-md border border-ok/30 bg-ok-bg px-3 py-2 text-sm text-ok" role="status">Kontrola termínů: zařazeno {job.data.messagesQueued} zpráv.</div>}
      {(job.error || retry.error) && <div className="mb-3"><ErrorBox error={job.error ?? retry.error} /></div>}
      <div className="mb-3 flex flex-wrap items-center gap-1.5">
        {([[undefined, 'Vše'], ['Pending', 'Čeká'], ['Sent', 'Odesláno'], ['Failed', 'Chyba'], ['Dead', 'Neodesláno']] as const).map(([v, l]) => (
          <Chip key={l} active={status === v} onClick={() => setStatus(v)}>
            {l}
          </Chip>
        ))}
        <span className="mx-1 hidden h-5 w-px bg-line sm:block" />
        {([[undefined, 'Všechny kanály'], ['AriaApi', 'ARIA REST'], ['AriaBatchFile', 'ARIA soubor'], ['Email', 'E-mail']] as const).map(([v, l]) => (
          <Chip key={l} active={channel === v} onClick={() => setChannel(v)}>
            {l}
          </Chip>
        ))}
      </div>
      {list.error && <ErrorBox error={list.error} />}
      {list.isLoading && <Loading />}
      {list.data && (
        <div className="overflow-x-auto rounded-lg border border-line bg-white">
          <table className="w-full min-w-[52rem] text-sm">
            <thead className="border-b border-line bg-canvas text-left text-xs uppercase tracking-wide text-muted">
              <tr>
                <th className="px-3 py-2">Vytvořeno</th>
                <th className="px-2 py-2">Kanál</th>
                <th className="px-2 py-2">Zpráva</th>
                <th className="px-2 py-2">Stav</th>
                <th className="px-2 py-2">Pokusy</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody>
              {list.data.length === 0 && (
                <tr>
                  <td colSpan={6}>
                    <Empty>Žádné zprávy.</Empty>
                  </td>
                </tr>
              )}
              {list.data.map((m) => (
                <Fragment key={m.id}>
                  <tr className="border-b border-line">
                    <td className="px-3 py-2 whitespace-nowrap">{formatDateTime(m.createdAt)}</td>
                    <td className="px-2 py-2 whitespace-nowrap">{channelLabel[m.channel]}</td>
                    <td className="px-2 py-2">
                      <div>{m.summary}</div>
                      <div className="text-xs text-muted">
                        {m.messageType}
                        {m.seriesId && (
                          <>
                            {' · '}
                            <Link className="text-action hover:underline" to="/series/$id" params={{ id: String(m.seriesId) }}>
                              série
                            </Link>
                          </>
                        )}
                        {' · '}
                        <button className="text-action hover:underline" onClick={() => setExpanded(expanded === m.id ? null : m.id)}>
                          {expanded === m.id ? 'skrýt obsah' : 'obsah'}
                        </button>
                      </div>
                    </td>
                    <td className="px-2 py-2">
                      <OutboxStatusBadge status={m.status} />
                      {m.lastError && m.status !== 'Sent' && <div className="text-xs text-warn">{m.lastError}</div>}
                      {m.sentAt && <div className="text-xs text-muted">{formatDateTime(m.sentAt)}</div>}
                      {m.nextAttemptAt && m.status === 'Failed' && <div className="text-xs text-muted">další pokus {formatDateTime(m.nextAttemptAt)}</div>}
                    </td>
                    <td className="px-2 py-2 tabular-nums">{m.attempts}</td>
                    <td className="px-3 py-2 text-right">
                      {has(P.outboxManage) && (m.status === 'Failed' || m.status === 'Dead') && (
                        <Button variant="secondary" className="px-3 py-1" disabled={retry.isPending} onClick={() => retry.mutate(m.id)}>
                          Odeslat znovu
                        </Button>
                      )}
                    </td>
                  </tr>
                  {expanded === m.id && (
                    <tr className="border-b border-line bg-canvas">
                      <td colSpan={6} className="px-3 py-2">
                        <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-all text-xs">{prettyJson(m.payload)}</pre>
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}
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
