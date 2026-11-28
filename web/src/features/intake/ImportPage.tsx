import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Link } from '@tanstack/react-router'
import { api, unwrap, type Schemas } from '../../app/api'
import { useHasPermission } from '../../app/auth'
import { P } from '../../app/permissions'
import { Badge, type Tone } from '../../ui/Badge'
import { Button } from '../../ui/Button'
import { Card } from '../../ui/Card'
import { Chip } from '../../ui/Chip'
import { formatDate, formatDateTime } from '../../ui/format'
import { inputClass } from '../../ui/inputs'
import { PageHeader } from '../../ui/PageHeader'
import { Empty, ErrorBox, Loading } from '../../ui/States'

type Status = Schemas['IntakeStatus']

const proposalLabel: Record<Schemas['IntakeProposal'], [string, Tone]> = {
  NewPatientAndSeries: ['Nový pacient + série', 'info'],
  ExistingPatientNewSeries: ['Existuje – jen nová série', 'ok'],
  SeriesExists: ['Série už existuje – přeskočit', 'warn'],
}
const statusLabel: Record<Status, [string, Tone]> = {
  Pending: ['Čeká na potvrzení', 'info'],
  Confirmed: ['Potvrzeno', 'ok'],
  Rejected: ['Zamítnuto', 'muted'],
  Skipped: ['Přeskočeno', 'muted'],
  Failed: ['Chyba', 'warn'],
}

export function ImportPage() {
  const has = useHasPermission()
  const qc = useQueryClient()
  const [status, setStatus] = useState<Status | undefined>('Pending')
  const [selected, setSelected] = useState<Set<number>>(new Set())
  const [reason, setReason] = useState('')
  const [result, setResult] = useState<string | null>(null)
  const canDecide = has(P.intakeConfirm)

  const records = useQuery({
    queryKey: ['intake', status],
    queryFn: () => unwrap(api.GET('/api/intake', { params: { query: { status } } })),
    refetchInterval: 5000,
  })
  const pendingIds = (records.data ?? []).filter((r) => r.status === 'Pending').map((r) => r.id)

  const done = (res: Schemas['IntakeDecisionResultDto'][]) => {
    const count = (st: Status) => res.filter((r) => r.status === st).length
    const parts = [
      count('Confirmed') && `potvrzeno ${count('Confirmed')}`,
      count('Skipped') && `přeskočeno ${count('Skipped')}`,
      count('Rejected') && `zamítnuto ${count('Rejected')}`,
      res.filter((r) => r.error).length && `chyby ${res.filter((r) => r.error).length}`,
    ].filter(Boolean)
    setResult(`Hotovo: ${parts.join(', ')}.`)
    setSelected(new Set())
    setReason('')
    qc.invalidateQueries({ queryKey: ['intake'] })
    qc.invalidateQueries({ queryKey: ['series'] })
  }
  const confirm = useMutation({
    mutationFn: (ids: number[]) => unwrap(api.POST('/api/intake/confirm', { body: { ids } })),
    onSuccess: done,
  })
  const reject = useMutation({
    mutationFn: (ids: number[]) => unwrap(api.POST('/api/intake/reject', { body: { ids, reason: reason || null } })),
    onSuccess: done,
  })

  const toggle = (id: number) =>
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  const allSelected = pendingIds.length > 0 && pendingIds.every((id) => selected.has(id))

  return (
    <div>
      <PageHeader title="Import z CT" subtitle="Pacienti z CT simulátoru (API a CSV složka) čekající na kontrolu" />
      <div className="mb-3 flex flex-wrap gap-1.5">
        {([['Pending', 'Ke kontrole'], [undefined, 'Vše'], ['Confirmed', 'Potvrzené'], ['Rejected', 'Zamítnuté'], ['Skipped', 'Přeskočené'], ['Failed', 'Chyby']] as const).map(([v, l]) => (
          <Chip key={l} active={status === v} onClick={() => { setStatus(v); setSelected(new Set()) }}>
            {l}
          </Chip>
        ))}
      </div>

      {canDecide && pendingIds.length > 0 && (
        <div className="mb-3 flex flex-wrap items-center gap-2 rounded-lg border border-line bg-white p-3">
          <span className="text-sm">
            Vybráno <b>{selected.size}</b>
          </span>
          <Button disabled={!selected.size || confirm.isPending} onClick={() => confirm.mutate([...selected])}>
            Potvrdit vybrané
          </Button>
          <input className={`${inputClass} w-full sm:w-64`} placeholder="Důvod zamítnutí (nepovinné)" value={reason} onChange={(e) => setReason(e.target.value)} />
          <Button variant="secondary" disabled={!selected.size || reject.isPending} onClick={() => reject.mutate([...selected])}>
            Zamítnout vybrané
          </Button>
        </div>
      )}
      {result && (
        <div className="mb-3 rounded-md border border-ok/30 bg-ok-bg px-3 py-2 text-sm text-ok" role="status">
          {result}
        </div>
      )}
      {(confirm.error || reject.error) && <div className="mb-3"><ErrorBox error={confirm.error ?? reject.error} /></div>}
      {records.error && <ErrorBox error={records.error} />}
      {records.isLoading && <Loading />}
      {records.data && (
        <div className="overflow-x-auto rounded-lg border border-line bg-white">
          <table className="w-full min-w-[52rem] text-sm">
            <thead className="border-b border-line bg-canvas text-left text-xs uppercase tracking-wide text-muted">
              <tr>
                <th className="w-10 px-3 py-2">
                  {canDecide && pendingIds.length > 0 && (
                    <input
                      type="checkbox"
                      aria-label="Vybrat vše"
                      checked={allSelected}
                      onChange={() => setSelected(allSelected ? new Set() : new Set(pendingIds))}
                    />
                  )}
                </th>
                <th className="px-2 py-2">Pacient</th>
                <th className="px-2 py-2">Kurz</th>
                <th className="px-2 py-2">CT simulace</th>
                <th className="px-2 py-2">Návrh</th>
                <th className="px-2 py-2">Stav</th>
                <th className="px-3 py-2">Zdroj</th>
              </tr>
            </thead>
            <tbody>
              {records.data.length === 0 && (
                <tr>
                  <td colSpan={7}>
                    <Empty>Nic ke kontrole.</Empty>
                  </td>
                </tr>
              )}
              {records.data.map((r) => {
                const [pl, pt] = proposalLabel[r.proposal]
                const [sl, stTone] = statusLabel[r.status]
                return (
                  <tr key={r.id} className={`border-b border-line last:border-b-0 ${selected.has(r.id) ? 'bg-action/5' : ''}`}>
                    <td className="px-3 py-2">
                      {canDecide && r.status === 'Pending' && (
                        <input type="checkbox" aria-label={`Vybrat ${r.lastName}`} checked={selected.has(r.id)} onChange={() => toggle(r.id)} />
                      )}
                    </td>
                    <td className="px-2 py-2">
                      <div className="font-bold">
                        {r.lastName} {r.firstName}
                      </div>
                      <div className="text-xs text-muted tabular-nums">{r.birthNumber}</div>
                    </td>
                    <td className="px-2 py-2 font-bold">{r.courseCode}</td>
                    <td className="px-2 py-2 tabular-nums">{formatDate(r.ctSimulationDate)}</td>
                    <td className="px-2 py-2">
                      <Badge tone={pt}>{pl}</Badge>
                    </td>
                    <td className="px-2 py-2">
                      <Badge tone={stTone}>{sl}</Badge>
                      {r.error && <div className="text-xs text-warn">{r.error}</div>}
                      {r.resolvedAt && (
                        <div className="text-xs text-muted">
                          {formatDateTime(r.resolvedAt)} {r.resolvedByName}
                        </div>
                      )}
                      {r.seriesId && (
                        <Link className="text-xs text-action hover:underline" to="/series/$id" params={{ id: String(r.seriesId) }}>
                          otevřít sérii →
                        </Link>
                      )}
                    </td>
                    <td className="px-3 py-2 text-xs text-muted">
                      {r.source === 'Api' ? 'API' : 'CSV'} · {r.sourceSystem}
                      <div>{formatDateTime(r.receivedAt)}</div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
      <Batches />
    </div>
  )
}

function Batches() {
  const has = useHasPermission()
  const qc = useQueryClient()
  const batches = useQuery({ queryKey: ['intake', 'batches'], queryFn: () => unwrap(api.GET('/api/intake/batches')) })
  const retry = useMutation({
    mutationFn: (id: number) => unwrap(api.POST('/api/intake/batches/{id}/retry', { params: { path: { id } } })),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['intake'] }),
  })
  return (
    <Card flush className="mt-6">
      <h2 className="px-4 pt-4 font-bold">Dávky z CSV složky</h2>
      {batches.isLoading && <Loading />}
      {batches.error && <div className="p-4"><ErrorBox error={batches.error} /></div>}
      {retry.error && <div className="px-4 pt-2"><ErrorBox error={retry.error} /></div>}
      {batches.data?.length === 0 && <Empty>Zatím žádné dávky.</Empty>}
      {!!batches.data?.length && (
        <div className="overflow-x-auto">
          <table className="mt-2 w-full min-w-[40rem] text-sm">
            <thead className="border-y border-line bg-canvas text-left text-xs uppercase tracking-wide text-muted">
              <tr>
                <th className="px-4 py-2">Soubor</th>
                <th className="px-2 py-2">Přijato</th>
                <th className="px-2 py-2">Řádky</th>
                <th className="px-2 py-2">Stav</th>
                <th className="px-4 py-2" />
              </tr>
            </thead>
            <tbody>
              {batches.data.map((b) => (
                <tr key={b.id} className="border-b border-line last:border-b-0">
                  <td className="px-4 py-2 font-mono text-xs">{b.fileName}</td>
                  <td className="px-2 py-2">{formatDateTime(b.receivedAt)}</td>
                  <td className="px-2 py-2 tabular-nums">
                    {b.rowsAccepted} / {b.rowsRead}
                  </td>
                  <td className="px-2 py-2">
                    {b.status === 'Processed' ? <Badge tone="ok">Zpracováno</Badge> : <Badge tone="warn">Chyba</Badge>}
                    {b.error && <div className="text-xs text-warn">{b.error}</div>}
                  </td>
                  <td className="px-4 py-2 text-right">
                    {b.status === 'Failed' && has(P.intakeConfirm) && (
                      <Button variant="secondary" className="px-3 py-1" disabled={retry.isPending} onClick={() => retry.mutate(b.id)}>
                        Zkusit znovu
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  )
}
