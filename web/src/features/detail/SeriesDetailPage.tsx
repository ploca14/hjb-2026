import { useQuery } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { Link, useParams } from '@tanstack/react-router'
import { api, unwrap, type Schemas } from '../../app/api'
import { useHasPermission, useMe } from '../../app/auth'
import { P } from '../../app/permissions'
import { Badge } from '../../ui/Badge'
import { Button } from '../../ui/Button'
import { Card } from '../../ui/Card'
import { formatDate, formatDateTime, relativeDays, roleLabel } from '../../ui/format'
import { inputClass } from '../../ui/inputs'
import { Empty, ErrorBox, Loading } from '../../ui/States'
import { errorText } from '../../ui/errors'
import {
  useAddCourse,
  useArchiveSeries,
  useAssignStep,
  useCompleteStep,
  useLookups,
  useSeriesDetail,
  useUpdateSeries,
  type SeriesDetail,
} from '../series/queries'
import { completeRefusal, STEP_LABELS } from '../series/steps'
import { EXPLICIT } from '../series/views'
import { channelLabel } from '../admin/outbox'
import { OutboxStatusBadge } from '../admin/outboxBits'

type Step = Schemas['StepDto']

export function SeriesDetailPage() {
  const id = Number(useParams({ from: '/_app/series/$id' }).id)
  const { data: s, isLoading, error } = useSeriesDetail(id)

  if (isLoading) return <Loading />
  if (error) return <ErrorBox error={error} />
  if (!s) return null

  return (
    <div>
      <Header s={s} />
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="flex min-w-0 flex-col gap-4">
          <StepsCard s={s} />
          <CoursesCard s={s} />
          {s.dataIssues.length > 0 && (
            <Card>
              <h2 className="mb-2 font-bold">Datové chyby</h2>
              <ul className="space-y-1 text-sm">
                {s.dataIssues.map((d) => (
                  <li key={d.id} className="flex flex-wrap items-center gap-2">
                    <Badge tone={d.status === 'Open' ? 'warn' : 'ok'}>{d.status === 'Open' ? 'otevřená' : 'vyřešená'}</Badge>
                    {d.detail}
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
        <div className="flex min-w-0 flex-col gap-4">
          <DatesCard s={s} />
          <HistoryCard id={s.id} />
          <IntegrationCard id={s.id} />
        </div>
      </div>
    </div>
  )
}

function Header({ s }: { s: SeriesDetail }) {
  const has = useHasPermission()
  const archive = useArchiveSeries()
  const { data: lookups } = useLookups()
  const current = s.currentStep ? (lookups?.steps.find((x) => x.step === s.currentStep)?.displayName ?? STEP_LABELS[s.currentStep]) : null
  return (
    <div className="mb-4">
      <Link to="/" state={EXPLICIT} className="text-sm text-action hover:underline">
        ← Přehled sérií
      </Link>
      <div className="mt-1 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">
            {s.patient.lastName} {s.patient.firstName}{' '}
            <span className="align-middle text-base font-normal text-muted tabular-nums">RČ {s.patient.birthNumber}</span>
          </h1>
          <div className="mt-1 flex flex-wrap items-center gap-1.5">
            <Badge tone="info">Série {s.code}</Badge>
            {s.legacyCode && s.legacyCode !== s.code && <Badge tone="muted">Access: {s.legacyCode}</Badge>}
            {s.courses.map((c) => (
              <Badge key={c.id} tone="muted">
                {c.code}
              </Badge>
            ))}
            {current ? <Badge tone="info">Aktuálně: {current}</Badge> : <Badge tone="ok">Vše hotovo</Badge>}
            {s.highlights.hasOverdueStep && <Badge tone="warn">Po termínu</Badge>}
            {s.highlights.missingContouringDate && <Badge tone="warn">Chybí datum zakreslení</Badge>}
            {s.highlights.missingPlanner && <Badge tone="warn">Chybí plánující</Badge>}
            {s.dataIssues.some((d) => d.status === 'Open') && <Badge tone="warn">Datová chyba</Badge>}
            {s.isArchived && <Badge tone="muted">Archivováno</Badge>}
          </div>
        </div>
        {has(P.archiveManage) && (
          <Button variant="secondary" disabled={archive.isPending} onClick={() => archive.mutate({ id: s.id, isArchived: !s.isArchived })}>
            {s.isArchived ? 'Vrátit z archivu' : 'Archivovat'}
          </Button>
        )}
      </div>
      {archive.error && <div className="mt-2"><ErrorBox error={archive.error} /></div>}
    </div>
  )
}

function StepsCard({ s }: { s: SeriesDetail }) {
  const steps = s.steps
  return (
    <Card flush>
      <h2 className="px-4 pt-4 font-bold">Kroky</h2>
      <div className="overflow-x-auto">
        <table className="mt-2 w-full min-w-[40rem] text-sm">
          <thead className="border-y border-line bg-canvas text-left text-xs uppercase tracking-wide text-muted">
            <tr>
              <th className="px-4 py-2">Krok</th>
              <th className="px-2 py-2">Stav</th>
              <th className="px-2 py-2">Řešitel</th>
              <th className="px-2 py-2">Termín</th>
              <th className="px-4 py-2 text-right">Akce</th>
            </tr>
          </thead>
          <tbody>
            {steps.map((st) => (
              <StepRow key={st.id} st={st} s={s} />
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  )
}

function StatusBadge({ st }: { st: Step }) {
  if (st.isLate) return <Badge tone="warn">Po termínu</Badge>
  switch (st.status) {
    case 'Done':
      return <Badge tone="ok">Hotovo</Badge>
    case 'Open':
      return <Badge tone="info">Aktuální</Badge>
    case 'Pending':
      return <Badge tone="muted">Čeká</Badge>
    default:
      return <Badge tone="muted">Neuplatní se</Badge>
  }
}

function StepRow({ st, s }: { st: Step; s: SeriesDetail }) {
  const { data: me } = useMe()
  const has = useHasPermission()
  const { data: lookups } = useLookups()
  const assign = useAssignStep()
  const complete = useCompleteStep()
  const [handover, setHandover] = useState(false)
  const [nextAssignee, setNextAssignee] = useState<string>('')

  const candidates = (role: string | null) => lookups?.users.filter((u) => u.roleName === role) ?? []
  const canAssign = has(P.seriesAssign) && !!st.responsibleRole && (st.status === 'Open' || st.status === 'Pending')
  const refusal = completeRefusal(me, st.responsibleRole, st.displayName)
  const next = s.steps.find((x) => x.order > st.order && x.status === 'Pending' && x.responsibleRole)
  const label = st.courseCode ? `${st.displayName} ${st.courseCode}` : st.displayName

  return (
    <>
      <tr className={`border-b border-line last:border-b-0 ${st.isLate ? 'bg-warn-bg/60' : st.status === 'Open' ? 'bg-action/5' : ''}`}>
        <td className="px-4 py-2">
          <div className="flex gap-2">
            <span className="w-5 shrink-0 pt-0.5 text-center text-xs font-bold text-muted">{st.shortCode}</span>
            <div>
              <div className="font-bold">{label}</div>
              <div className="text-xs text-muted">
                {st.responsibleRole ? roleLabel[st.responsibleRole] ?? st.responsibleRole : 'systém'}
                {st.isReportedToAria && ' · ARIA'}
              </div>
            </div>
          </div>
        </td>
        <td className="px-2 py-2">
          <StatusBadge st={st} />
          {st.completedAt && (
            <div className="mt-0.5 text-xs text-muted">
              {formatDateTime(st.completedAt)}
              {st.completedByName && `, ${st.completedByName}`}
            </div>
          )}
        </td>
        <td className="px-2 py-2">
          {st.responsibleRole ? (
            <select
              aria-label={`Řešitel – ${label}`}
              className={`${inputClass} w-44 ${!st.assigneeUserId && st.status === 'Open' ? 'border-warn' : ''}`}
              disabled={!canAssign || assign.isPending}
              value={st.assigneeUserId ?? ''}
              onChange={(e) => assign.mutate({ stepId: st.id, assigneeUserId: e.target.value ? Number(e.target.value) : null })}
            >
              <option value="">– nepřiřazeno –</option>
              {candidates(st.responsibleRole).map((u) => (
                <option key={u.id} value={u.id}>
                  {u.displayName}
                </option>
              ))}
              {st.assigneeUserId && !candidates(st.responsibleRole).some((u) => u.id === st.assigneeUserId) && (
                <option value={st.assigneeUserId}>{st.assigneeName}</option>
              )}
            </select>
          ) : (
            <span className="text-muted">–</span>
          )}
          {assign.error && <div className="mt-1 text-xs text-warn">{errorText(assign.error)}</div>}
        </td>
        <td className={`whitespace-nowrap px-2 py-2 tabular-nums ${st.isLate ? 'font-bold text-warn' : ''}`}>{formatDate(st.dueDate) || '–'}</td>
        <td className="px-4 py-2 text-right">
          {st.status === 'Open' && st.responsibleRole && (
            <Button
              className="px-3 py-1"
              disabled={!!refusal || complete.isPending}
              title={refusal ?? 'Dokončit krok'}
              onClick={() => setHandover(true)}
            >
              Hotovo
            </Button>
          )}
        </td>
      </tr>
      {(handover || complete.error) && (
        <tr className="border-b border-line bg-canvas">
          <td colSpan={5} className="px-4 py-3">
            {complete.error && <div className="mb-2"><ErrorBox error={complete.error} /></div>}
            {handover && (
              <form
                className="flex flex-wrap items-center gap-2 text-sm"
                onSubmit={(e) => {
                  e.preventDefault()
                  complete.mutate(
                    { stepId: st.id, nextAssigneeUserId: nextAssignee ? Number(nextAssignee) : null },
                    { onSuccess: () => setHandover(false) },
                  )
                }}
              >
                <span className="font-bold">Dokončit „{label}“.</span>
                {next && (
                  <label className="flex items-center gap-2">
                    Předat krok {next.displayName}:
                    <select className={inputClass} value={nextAssignee} onChange={(e) => setNextAssignee(e.target.value)}>
                      <option value="">– bez předání –</option>
                      {candidates(next.responsibleRole).map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.displayName}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <Button type="submit" className="px-3 py-1" disabled={complete.isPending}>
                  Potvrdit
                </Button>
                <Button type="button" variant="ghost" className="px-3 py-1" onClick={() => { setHandover(false); complete.reset() }}>
                  Zrušit
                </Button>
              </form>
            )}
          </td>
        </tr>
      )}
    </>
  )
}

function CoursesCard({ s }: { s: SeriesDetail }) {
  const has = useHasPermission()
  const [adding, setAdding] = useState(false)
  return (
    <Card flush>
      <div className="flex items-center justify-between px-4 pt-4">
        <h2 className="font-bold">Kurzy</h2>
        {has(P.seriesEdit) && !adding && (
          <Button variant="secondary" className="px-3 py-1" onClick={() => setAdding(true)}>
            + Přidat kurz
          </Button>
        )}
      </div>
      {adding && <AddCourseForm s={s} onDone={() => setAdding(false)} />}
      {s.courses.length === 0 ? (
        <Empty>Série zatím nemá žádný kurz.</Empty>
      ) : (
        <div className="overflow-x-auto">
          <table className="mt-2 w-full min-w-[36rem] text-sm">
            <thead className="border-y border-line bg-canvas text-left text-xs uppercase tracking-wide text-muted">
              <tr>
                <th className="px-4 py-2">Kurz</th>
                <th className="px-2 py-2">Lokalita</th>
                <th className="px-2 py-2">Technika</th>
                <th className="px-2 py-2">Přístroj</th>
                <th className="px-2 py-2">Naplánováno</th>
                <th className="px-4 py-2">Ověřeno</th>
              </tr>
            </thead>
            <tbody>
              {s.courses.map((c) => (
                <tr key={c.id} className={`border-b border-line last:border-b-0 ${c.isActive ? '' : 'text-muted line-through'}`}>
                  <td className="px-4 py-2 font-bold">
                    {c.code}
                    {c.legacyCode && c.legacyCode !== c.code && <span className="ml-1 text-xs font-normal text-muted">(Access {c.legacyCode})</span>}
                    {c.hasOpenDataIssue && <span className="ml-1"><Badge tone="warn">datová chyba</Badge></span>}
                  </td>
                  <td className="px-2 py-2">{c.siteName ?? '–'}</td>
                  <td className="px-2 py-2">{c.techniqueName ?? '–'}</td>
                  <td className="px-2 py-2">{c.machineName ?? '–'}</td>
                  <td className="px-2 py-2">{c.isPlanned ? <Badge tone="ok">ano</Badge> : <Badge tone="muted">ne</Badge>}</td>
                  <td className="px-4 py-2">
                    {!c.requiresVerification ? <Badge tone="muted">nevyžaduje</Badge> : c.isVerified ? <Badge tone="ok">ano</Badge> : <Badge tone="muted">ne</Badge>}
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

function AddCourseForm({ s, onDone }: { s: SeriesDetail; onDone: () => void }) {
  const { data: lookups } = useLookups()
  const add = useAddCourse()
  const [f, setF] = useState({ number: '', siteId: '', techniqueId: '', machineId: '' })
  const num = (v: string) => (v ? Number(v) : null)
  const submit = (e: FormEvent) => {
    e.preventDefault()
    add.mutate(
      { id: s.id, body: { number: num(f.number), siteId: num(f.siteId), techniqueId: num(f.techniqueId), machineId: num(f.machineId), note: null } },
      { onSuccess: onDone },
    )
  }
  const sel = (key: 'siteId' | 'techniqueId' | 'machineId', label: string, items: { id: number; name: string }[]) => (
    <label className="flex flex-col text-xs text-muted">
      {label}
      <select className={inputClass} value={f[key]} onChange={(e) => setF({ ...f, [key]: e.target.value })}>
        <option value="">–</option>
        {items.map((i) => (
          <option key={i.id} value={i.id}>
            {i.name}
          </option>
        ))}
      </select>
    </label>
  )
  return (
    <form onSubmit={submit} className="mx-4 mt-3 flex flex-wrap items-end gap-2 rounded-md border border-line bg-canvas p-3">
      <label className="flex flex-col text-xs text-muted">
        Číslo (prázdné = další)
        <div className="flex items-center gap-1 text-sm text-ink">
          C{s.number}.
          <input className={`${inputClass} w-16`} inputMode="numeric" value={f.number} onChange={(e) => setF({ ...f, number: e.target.value.replace(/\D/g, '') })} />
        </div>
      </label>
      {sel('siteId', 'Lokalita', lookups?.sites.filter((x) => x.isActive) ?? [])}
      {sel('techniqueId', 'Technika', lookups?.techniques.filter((x) => x.isActive) ?? [])}
      {sel('machineId', 'Přístroj', lookups?.machines.filter((x) => x.isActive) ?? [])}
      <Button type="submit" className="px-3 py-1.5" disabled={add.isPending}>
        Uložit
      </Button>
      <Button type="button" variant="ghost" className="px-3 py-1.5" onClick={onDone}>
        Zrušit
      </Button>
      {add.error && <div className="w-full"><ErrorBox error={add.error} /></div>}
    </form>
  )
}

function DatesCard({ s }: { s: SeriesDetail }) {
  const has = useHasPermission()
  const update = useUpdateSeries()
  const [f, setF] = useState({ ct: s.ctSimulationDate ?? '', contouring: s.contouringDate ?? '', start: s.startDate ?? '', note: s.note ?? '' })
  const [prev, setPrev] = useState(s)
  if (prev !== s) {
    setPrev(s)
    setF({ ct: s.ctSimulationDate ?? '', contouring: s.contouringDate ?? '', start: s.startDate ?? '', note: s.note ?? '' })
  }
  const editable = has(P.seriesEdit)
  const dirty = f.ct !== (s.ctSimulationDate ?? '') || f.contouring !== (s.contouringDate ?? '') || f.start !== (s.startDate ?? '') || f.note !== (s.note ?? '')
  const submit = (e: FormEvent) => {
    e.preventDefault()
    update.mutate({ id: s.id, body: { ctSimulationDate: f.ct || null, contouringDate: f.contouring || null, startDate: f.start || null, note: f.note || null, reason: null } })
  }
  const field = (key: 'ct' | 'contouring' | 'start', label: string, warn?: boolean) => (
    <label className="flex items-center justify-between gap-2 text-sm">
      <span className={warn ? 'font-bold text-warn' : 'text-muted'}>{label}</span>
      <input type="date" className={`${inputClass} w-40 ${warn ? 'border-warn bg-warn-bg' : ''}`} disabled={!editable} value={f[key]} onChange={(e) => setF({ ...f, [key]: e.target.value })} />
    </label>
  )
  return (
    <Card>
      <h2 className="mb-3 font-bold">Data</h2>
      <form onSubmit={submit} className="flex flex-col gap-2">
        {field('ct', 'CT simulace')}
        {field('contouring', 'Zakreslení', !f.contouring)}
        {field('start', 'Zahájení')}
        <div className="flex items-center justify-between gap-2 text-sm">
          <span className="text-muted">R&amp;V (OVS)</span>
          <span className="w-40 px-2 font-bold tabular-nums" title="Odvozeno: poslední pracovní den před zahájením">
            {formatDate(s.recordAndVerifyDate) || '–'}
          </span>
        </div>
        {s.daysToStart !== null && (
          <div className="text-right text-xs font-bold text-action-dark">Zahájení {relativeDays(s.daysToStart)}</div>
        )}
        <label className="flex flex-col gap-1 text-sm">
          <span className="text-muted">Poznámka</span>
          <textarea className={`${inputClass} min-h-16`} disabled={!editable} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />
        </label>
        <p className="text-xs text-muted">Datum R&amp;V se počítá automaticky jako předchozí pracovní den před zahájením.</p>
        {editable && (
          <Button type="submit" disabled={!dirty || update.isPending}>
            {update.isPending ? 'Ukládám…' : 'Uložit data'}
          </Button>
        )}
        {update.error && <ErrorBox error={update.error} />}
      </form>
    </Card>
  )
}

function HistoryCard({ id }: { id: number }) {
  const { data, isLoading, error } = useQuery({
    queryKey: ['history', id],
    queryFn: () => unwrap(api.GET('/api/series/{id}/history', { params: { path: { id } } })),
  })
  return (
    <Card>
      <h2 className="mb-2 font-bold">Historie</h2>
      {isLoading && <Loading />}
      {error && <ErrorBox error={error} />}
      {data?.length === 0 && <p className="text-sm text-muted">Bez záznamů.</p>}
      <ol className="max-h-80 space-y-2 overflow-y-auto text-sm">
        {data?.map((e) => (
          <li key={e.id} className="border-l-2 border-line pl-2">
            <div>{e.summary}</div>
            {e.changes.length > 0 && (
              <ul className="text-xs text-muted">
                {e.changes.map((c, i) => (
                  <li key={i}>
                    {c.field}: {c.old ?? '–'} → {c.new ?? '–'}
                  </li>
                ))}
              </ul>
            )}
            <div className="text-xs text-muted">
              {formatDateTime(e.occurredAt)} · {e.actor}
              {e.reason && ` · ${e.reason}`}
            </div>
          </li>
        ))}
      </ol>
    </Card>
  )
}


function IntegrationCard({ id }: { id: number }) {
  const { data, isLoading, error } = useQuery({
    queryKey: ['integration-log', id],
    queryFn: () => unwrap(api.GET('/api/series/{id}/integration-log', { params: { path: { id } } })),
    refetchInterval: 5000,
  })
  return (
    <Card>
      <h2 className="mb-2 font-bold">ARIA a e-maily</h2>
      {isLoading && <Loading />}
      {error && <ErrorBox error={error} />}
      {data?.length === 0 && <p className="text-sm text-muted">Žádné odchozí zprávy.</p>}
      <ul className="max-h-72 space-y-2 overflow-y-auto text-sm">
        {data?.map((m) => (
          <li key={m.id} className="border-l-2 border-line pl-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs font-bold text-muted">{channelLabel[m.channel]}</span>
              <OutboxStatusBadge status={m.status} />
            </div>
            <div>{m.summary}</div>
            <div className="text-xs text-muted">
              {formatDateTime(m.sentAt ?? m.createdAt)}
              {m.attempts > 1 && ` · ${m.attempts} pokusů`}
            </div>
            {m.lastError && m.status !== 'Sent' && <div className="text-xs text-warn">{m.lastError}</div>}
          </li>
        ))}
      </ul>
    </Card>
  )
}
