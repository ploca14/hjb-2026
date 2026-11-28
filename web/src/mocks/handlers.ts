/** MSW handlers for every /api endpoint (dev only). Mirrors CONTRACTS.md § 5 closely enough for the UI. */
import { http, HttpResponse, type HttpHandler } from 'msw'
import type { Schemas } from '../app/api'
import * as db from './db'

const KEY = 'rtcf-mock-user'
const problem = (status: number, title: string, detail?: string) =>
  HttpResponse.json({ type: 'about:blank', title, status, detail }, { status, headers: { 'Content-Type': 'application/problem+json' } })

const currentUser = () => {
  let id: string | null = null
  try {
    id = localStorage.getItem(KEY)
  } catch {
    /* ignore */
  }
  return db.users.find((u) => String(u.id) === id && u.isActive) ?? null
}
const can = (perm: string) => {
  const u = currentUser()
  return !!u && db.roleOf(u).permissions.includes(perm)
}
const guard = (perm: string) => {
  if (!currentUser()) return problem(401, 'Unauthorized')
  if (!can(perm)) return problem(403, 'Forbidden', `Chybí oprávnění ${perm}`)
  return null
}
const now = () => new Date().toISOString()
const actor = () => {
  const u = currentUser()
  return u ? db.displayName(u) : 'system'
}

function filterSeries(url: URL) {
  const filter = (url.searchParams.get('filter') ?? 'All') as NonNullable<Schemas['SeriesFilter']>
  const machineId = Number(url.searchParams.get('machineId')) || null
  const search = (url.searchParams.get('search') ?? '').trim().toLowerCase()
  const me = currentUser()
  const today = db.MOCK_TODAY
  let items = db.series.map(db.listItem)
  items = items.filter((s) => (filter === 'Archived' ? s.isArchived : !s.isArchived))
  const stepOf = (s: Schemas['SeriesListItemDto'], st: Schemas['WorkflowStep']) => s.steps.find((x) => x.step === st)!
  switch (filter) {
    case 'Mine':
      items = items.filter((s) => db.steps.some((x) => x.seriesId === s.id && x.status === 'Open' && x.assigneeUserId === me?.id))
      break
    case 'StartingWithin3Days':
      items = items.filter((s) => s.startDate && s.startDate >= today && s.startDate <= db.addDays(today, 3))
      break
    case 'ReadyForPlanning':
      items = items.filter((s) => stepOf(s, 'Contouring').status === 'Done' && stepOf(s, 'Planning').status !== 'Done')
      break
    case 'IncompleteRecords':
      items = items.filter((s) => !s.contouringDate || s.highlights.missingPlanner || s.courses.length === 0)
      break
    case 'ContouringOverdue':
      items = items.filter((s) => stepOf(s, 'Contouring').status !== 'Done' && !!s.contouringDate && s.contouringDate < today)
      break
  }
  if (machineId) items = items.filter((s) => s.courses.some((c) => c.machineId === machineId))
  if (search) items = items.filter((s) => s.birthNumber.includes(search) || s.lastName.toLowerCase().includes(search) || s.firstName.toLowerCase().includes(search))
  const sort = url.searchParams.get('sort') ?? 'StartDate'
  const key = (s: Schemas['SeriesListItemDto']) =>
    sort === 'LastName' ? s.lastName + s.firstName : sort === 'ContouringDate' ? (s.contouringDate ?? '9999') : (s.startDate ?? '9999')
  items.sort((a, b) => key(a).localeCompare(key(b), 'cs'))
  if (sort === 'StartDateDesc' || sort === 'CreatedAtDesc') items.reverse()
  return items
}

function kpis(): Schemas['SeriesKpisDto'] {
  const active = db.series.filter((s) => !s.isArchived).map(db.listItem)
  const st = (s: Schemas['SeriesListItemDto'], x: Schemas['WorkflowStep']) => s.steps.find((y) => y.step === x)!
  return {
    contouringOverdue: active.filter((s) => st(s, 'Contouring').status !== 'Done' && !!s.contouringDate && s.contouringDate < db.MOCK_TODAY).length,
    waitingForPlanner: active.filter((s) => s.highlights.missingPlanner).length,
    startingWithin3Days: active.filter((s) => s.startDate && s.startDate >= db.MOCK_TODAY && s.startDate <= db.addDays(db.MOCK_TODAY, 3)).length,
    awaitingVerification: active.filter((s) => st(s, 'Verification').status === 'Open').length,
  }
}

const findSeries = (id: string | readonly string[] | undefined) => db.series.find((s) => s.id === Number(id))

function csv(items: Schemas['SeriesListItemDto'][]) {
  const fmt = (d: string | null) => (d ? `${Number(d.slice(8))}.${Number(d.slice(5, 7))}.${d.slice(0, 4)}` : '')
  const head = 'RČ;Příjmení;Jméno;Série;Staženo;Lékař;OVS;Zahájení;Zakreslení;Plánuje;Archiv;Poznámka;Kurzy'
  const rows = items.map((s) =>
    [s.birthNumber, s.lastName, s.firstName, s.code, s.dataDownloadedByName ?? '', s.physicianName ?? '', fmt(s.recordAndVerifyDate),
      fmt(s.startDate), fmt(s.contouringDate), s.plannerName ?? '', s.isArchived ? 'ano' : 'ne', (s.note ?? '').replace(/;/g, ','),
      s.courses.map((c) => `${c.code} ${c.siteName ?? ''} ${c.techniqueName ?? ''} ${c.machineName ?? ''}`).join(' | ')].join(';'),
  )
  return '﻿' + [head, ...rows].join('\r\n')
}

export const handlers: HttpHandler[] = [
  // ---- auth ----
  http.post('/api/auth/login', async ({ request }) => {
    const body = (await request.json()) as Schemas['LoginRequest']
    const u = db.users.find((x) => x.userName === body.userName && x.isActive)
    if (!u || body.password !== 'Demo123!') return problem(401, 'Neplatné přihlašovací údaje')
    localStorage.setItem(KEY, String(u.id))
    return HttpResponse.json(db.meDto(u))
  }),
  http.post('/api/auth/logout', () => {
    localStorage.removeItem(KEY)
    return new HttpResponse(null, { status: 204 })
  }),
  http.get('/api/auth/me', () => {
    const u = currentUser()
    return u ? HttpResponse.json(db.meDto(u)) : problem(401, 'Unauthorized')
  }),
  http.put('/api/auth/me/preferences', async ({ request }) => {
    const u = currentUser()
    if (!u) return problem(401, 'Unauthorized')
    u.preferredView = ((await request.json()) as Schemas['UpdatePreferencesRequest']).preferredView
    return new HttpResponse(null, { status: 204 })
  }),

  // ---- users, roles ----
  http.get('/api/users', () => guard('users.manage') ?? HttpResponse.json(db.users.map(db.userDto))),
  http.post('/api/users', async ({ request }) => {
    const g = guard('users.manage')
    if (g) return g
    const b = (await request.json()) as Schemas['CreateUserRequest']
    if (b.userName && db.users.some((x) => x.userName === b.userName)) return problem(409, 'Uživatelské jméno už existuje')
    const u: db.MockUser = { id: Math.max(...db.users.map((x) => x.id)) + 1, userName: b.userName, firstName: b.firstName, lastName: b.lastName, email: b.email, roleId: b.roleId, externalId: b.externalId, isActive: true, legacyKey: null, preferredView: null }
    db.users.push(u)
    return HttpResponse.json(db.userDto(u), { status: 201 })
  }),
  http.put('/api/users/:id', async ({ request, params }) => {
    const g = guard('users.manage')
    if (g) return g
    const u = db.users.find((x) => x.id === Number(params.id))
    if (!u) return problem(404, 'Not found')
    const b = (await request.json()) as Schemas['UpdateUserRequest']
    Object.assign(u, { firstName: b.firstName, lastName: b.lastName, roleId: b.roleId, email: b.email, externalId: b.externalId, isActive: b.isActive })
    return HttpResponse.json(db.userDto(u))
  }),
  http.get('/api/roles', () =>
    guard('roles.manage') ?? HttpResponse.json(db.roles.map((r) => ({ ...r, userCount: db.users.filter((u) => u.roleId === r.id).length }))),
  ),
  http.post('/api/roles', async ({ request }) => {
    const g = guard('roles.manage')
    if (g) return g
    const b = (await request.json()) as Schemas['SaveRoleRequest']
    const r = { id: Math.max(...db.roles.map((x) => x.id)) + 1, ...b, isSystem: false }
    db.roles.push(r)
    return HttpResponse.json({ ...r, userCount: 0 }, { status: 201 })
  }),
  http.put('/api/roles/:id', async ({ request, params }) => {
    const g = guard('roles.manage')
    if (g) return g
    const r = db.roles.find((x) => x.id === Number(params.id))
    if (!r) return problem(404, 'Not found')
    const b = (await request.json()) as Schemas['SaveRoleRequest']
    Object.assign(r, { displayName: b.displayName, description: b.description, permissions: b.permissions, name: r.isSystem ? r.name : b.name })
    return HttpResponse.json({ ...r, userCount: db.users.filter((u) => u.roleId === r.id).length })
  }),
  http.get('/api/permissions', () => guard('roles.manage') ?? HttpResponse.json(db.permissions)),

  // ---- lookups, series ----
  http.get('/api/lookups', () =>
    guard('series.read') ??
    HttpResponse.json<Schemas['LookupsDto']>({ sites: db.sites, techniques: db.techniques, machines: db.machines, users: db.assignableUsers(), steps: db.stepDefs }),
  ),
  http.get('/api/series', ({ request }) => {
    const g = guard('series.read')
    if (g) return g
    const url = new URL(request.url)
    const items = filterSeries(url)
    const page = Number(url.searchParams.get('page')) || 1
    const pageSize = Math.min(Number(url.searchParams.get('pageSize')) || 50, 500)
    return HttpResponse.json<Schemas['SeriesListResponse']>({
      items: items.slice((page - 1) * pageSize, page * pageSize), total: items.length, page, pageSize, kpis: kpis(),
    })
  }),
  http.get('/api/series/export.csv', ({ request }) => {
    const g = guard('series.read')
    if (g) return g
    return new HttpResponse(csv(filterSeries(new URL(request.url))), {
      headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="serie.csv"' },
    })
  }),
  http.get('/api/series/:id', ({ params }) => {
    const g = guard('series.read')
    if (g) return g
    const s = findSeries(params.id)
    return s ? HttpResponse.json(db.detail(s)) : problem(404, 'Série nenalezena')
  }),
  http.put('/api/series/:id', async ({ request, params }) => {
    const g = guard('series.edit')
    if (g) return g
    const s = findSeries(params.id)
    if (!s) return problem(404, 'Série nenalezena')
    const b = (await request.json()) as Schemas['UpdateSeriesRequest']
    const changes: Schemas['FieldChangeDto'][] = []
    const oldRv = db.rvDate(s)
    for (const f of ['ctSimulationDate', 'contouringDate', 'startDate', 'note'] as const) {
      if (s[f] !== b[f]) changes.push({ field: f, old: s[f], new: b[f] })
      s[f] = b[f]
    }
    if (oldRv !== db.rvDate(s)) changes.push({ field: 'recordAndVerifyDate', old: oldRv, new: db.rvDate(s) })
    db.recalcDueDates(s)
    db.addEvent({ seriesId: s.id, occurredAt: now(), actor: actor(), type: 'SeriesUpdated', entityType: 'Series', entityId: s.id, summary: `Série ${db.seriesCode(s)} upravena`, changes, reason: b.reason })
    return HttpResponse.json(db.detail(s))
  }),
  http.post('/api/series/:id/archive', async ({ request, params }) => {
    const g = guard('archive.manage')
    if (g) return g
    const s = findSeries(params.id)
    if (!s) return problem(404, 'Série nenalezena')
    const b = (await request.json()) as Schemas['ArchiveSeriesRequest']
    s.isArchived = b.isArchived
    db.addEvent({ seriesId: s.id, occurredAt: now(), actor: actor(), type: b.isArchived ? 'SeriesArchived' : 'SeriesUnarchived', entityType: 'Series', entityId: s.id, summary: b.isArchived ? 'Série archivována' : 'Série vrácena z archivu', reason: b.reason })
    return HttpResponse.json(db.detail(s))
  }),
  http.get('/api/series/:id/history', ({ params }) =>
    guard('series.read') ??
    HttpResponse.json(db.events.filter((e) => e.seriesId === Number(params.id)).sort((a, b) => b.occurredAt.localeCompare(a.occurredAt) || b.id - a.id)),
  ),
  http.get('/api/series/:id/integration-log', ({ params }) =>
    guard('series.read') ?? HttpResponse.json(db.outbox.filter((m) => m.seriesId === Number(params.id)).sort((a, b) => b.id - a.id)),
  ),
  http.post('/api/series/:id/courses', async ({ request, params }) => {
    const g = guard('series.edit')
    if (g) return g
    const s = findSeries(params.id)
    if (!s) return problem(404, 'Série nenalezena')
    const b = (await request.json()) as Schemas['CreateCourseRequest']
    const existing = db.courses.filter((c) => c.seriesId === s.id)
    const number = b.number ?? Math.max(0, ...existing.map((c) => c.number)) + 1
    if (existing.some((c) => c.number === number)) return problem(409, 'NumberTaken', `Kurz C${s.number}.${number} už existuje.`)
    const c = db.addCourse(s, number, b.siteId, b.techniqueId, b.machineId, b.note)
    db.addEvent({ seriesId: s.id, occurredAt: now(), actor: actor(), type: 'CourseAdded', entityType: 'Course', entityId: c.id, summary: `Přidán kurz ${db.courseCode(c)}` })
    return HttpResponse.json(db.detail(s), { status: 201 })
  }),
  http.post('/api/steps/:id/assign', async ({ request, params }) => {
    const g = guard('series.assign')
    if (g) return g
    const st = db.steps.find((x) => x.id === Number(params.id))
    if (!st) return problem(404, 'Krok nenalezen')
    const b = (await request.json()) as Schemas['AssignStepRequest']
    const d = db.stepDef(st.step)
    const target = db.users.find((u) => u.id === b.assigneeUserId)
    if (target && db.roleOf(target).name !== d.responsibleRole) return problem(409, 'RoleMismatch', `Krok ${d.displayName} vyžaduje roli ${d.responsibleRole}.`)
    st.assigneeUserId = b.assigneeUserId
    const at = now()
    db.addEvent({ seriesId: st.seriesId, occurredAt: at, actor: actor(), type: 'StepAssigned', entityType: 'WorkflowStepState', entityId: st.id, summary: `${d.displayName}: přiřazeno ${db.userName(st.assigneeUserId) ?? 'nikomu'}` })
    db.notifyAssignment(st, at)
    return HttpResponse.json(db.detail(findSeries(String(st.seriesId))!))
  }),
  http.post('/api/steps/:id/complete', async ({ request, params }) => {
    const g = guard('step.complete')
    if (g) return g
    const st = db.steps.find((x) => x.id === Number(params.id))
    if (!st) return problem(404, 'Krok nenalezen')
    const d = db.stepDef(st.step)
    if (st.status !== 'Open') return problem(409, 'StepNotOpen', 'Krok není otevřený.')
    const u = currentUser()!
    if (db.roleOf(u).name !== d.responsibleRole && !can('step.override'))
      return problem(403, 'Forbidden', `Krok ${d.displayName} dokončuje role ${d.responsibleRole}.`)
    const b = (await request.json()) as Schemas['CompleteStepRequest']
    const at = now()
    Object.assign(st, { status: 'Done', completedAt: at, completedByUserId: u.id })
    if (st.step === 'Verification' && st.courseId) db.courses.find((c) => c.id === st.courseId)!.isVerified = true
    if (st.step === 'Planning') db.courses.filter((c) => c.seriesId === st.seriesId && c.isActive).forEach((c) => (c.isPlanned = true))
    db.recalcStatuses(st.seriesId)
    db.addEvent({ seriesId: st.seriesId, occurredAt: at, actor: actor(), type: 'StepCompleted', entityType: 'WorkflowStepState', entityId: st.id, summary: `${d.displayName} dokončeno`, reason: b.reason })
    if (b.nextAssigneeUserId) {
      const next = db.steps.filter((x) => x.seriesId === st.seriesId && x.status === 'Open')
      for (const n of next) {
        n.assigneeUserId = b.nextAssigneeUserId
        db.addEvent({ seriesId: st.seriesId, occurredAt: at, actor: actor(), type: 'StepAssigned', entityType: 'WorkflowStepState', entityId: n.id, summary: `${db.stepDef(n.step).displayName}: přiřazeno ${db.userName(n.assigneeUserId)}` })
        db.notifyAssignment(n, at)
      }
    }
    return HttpResponse.json(db.detail(findSeries(String(st.seriesId))!))
  }),
  http.get('/api/patients', ({ request }) => {
    const g = guard('series.read')
    if (g) return g
    const q = (new URL(request.url).searchParams.get('search') ?? '').toLowerCase()
    return HttpResponse.json(
      db.patients
        .filter((p) => !q || p.birthNumber.includes(q) || p.lastName.toLowerCase().includes(q))
        .map((p) => ({ ...p, seriesCount: db.series.filter((s) => s.patientId === p.id).length })),
    )
  }),

  // ---- intake ----
  http.get('/api/intake', ({ request }) => {
    const g = guard('intake.read')
    if (g) return g
    const status = new URL(request.url).searchParams.get('status')
    return HttpResponse.json(db.intake.filter((r) => !status || r.status === status).sort((a, b) => b.receivedAt.localeCompare(a.receivedAt)))
  }),
  http.post('/api/intake/confirm', async ({ request }) => {
    const g = guard('intake.confirm')
    if (g) return g
    const { ids } = (await request.json()) as Schemas['IntakeDecisionRequest']
    const out: Schemas['IntakeDecisionResultDto'][] = []
    for (const id of ids) {
      const r = db.intake.find((x) => x.id === id)
      if (!r || r.status !== 'Pending') {
        out.push({ id, status: r?.status ?? 'Failed', patientId: null, seriesId: null, error: 'Záznam už byl vyřízen.' })
        continue
      }
      const [sNo, cNo] = r.courseCode.replace(/^C/i, '').split('.').map(Number)
      let p = db.patients.find((x) => x.birthNumber === r.birthNumber)
      const existing = p && db.series.find((s) => s.patientId === p!.id && s.number === sNo)
      Object.assign(r, { resolvedAt: now(), resolvedByName: actor() })
      if (existing) {
        Object.assign(r, { status: 'Skipped', patientId: p!.id, seriesId: existing.id, proposal: 'SeriesExists' })
      } else {
        if (!p) p = db.addPatient(r.birthNumber, r.lastName, r.firstName)
        const s = db.createSeries(p.id, sNo, r.ctSimulationDate, null, null, null, now())
        db.addCourse(s, cNo || 1, null, null, null)
        db.addEvent({ seriesId: s.id, occurredAt: now(), actor: actor(), type: 'SeriesCreated', entityType: 'Series', entityId: s.id, summary: `Série ${db.seriesCode(s)} založena z importu CT` })
        Object.assign(r, { status: 'Confirmed', patientId: p.id, seriesId: s.id })
      }
      out.push({ id, status: r.status, patientId: r.patientId, seriesId: r.seriesId, error: null })
    }
    return HttpResponse.json(out)
  }),
  http.post('/api/intake/reject', async ({ request }) => {
    const g = guard('intake.confirm')
    if (g) return g
    const { ids } = (await request.json()) as Schemas['RejectIntakeRequest']
    return HttpResponse.json(
      ids.map((id) => {
        const r = db.intake.find((x) => x.id === id)!
        Object.assign(r, { status: 'Rejected', resolvedAt: now(), resolvedByName: actor() })
        return { id, status: r.status, patientId: null, seriesId: null, error: null }
      }),
    )
  }),
  http.get('/api/intake/batches', () => guard('intake.read') ?? HttpResponse.json(db.batches)),
  http.post('/api/intake/batches/:id/retry', ({ params }) => {
    const g = guard('intake.confirm')
    if (g) return g
    const b = db.batches.find((x) => x.id === Number(params.id))
    if (!b) return problem(404, 'Not found')
    Object.assign(b, { status: 'Failed', error: 'Řádek 2: neplatné datum CtSimDate "31.09.2026" (opakováno)', receivedAt: now() })
    return HttpResponse.json(b)
  }),

  // ---- outbox, jobs ----
  http.get('/api/outbox', ({ request }) => {
    const g = guard('outbox.read')
    if (g) return g
    const url = new URL(request.url)
    const status = url.searchParams.get('status')
    const channel = url.searchParams.get('channel')
    const take = Number(url.searchParams.get('take')) || 200
    return HttpResponse.json(
      db.outbox.filter((m) => (!status || m.status === status) && (!channel || m.channel === channel)).sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id - a.id).slice(0, take),
    )
  }),
  http.post('/api/outbox/:id/retry', ({ params }) => {
    const g = guard('outbox.manage')
    if (g) return g
    const m = db.outbox.find((x) => x.id === Number(params.id))
    if (!m) return problem(404, 'Not found')
    Object.assign(m, { status: 'Sent', attempts: m.attempts + 1, sentAt: now(), nextAttemptAt: null, lastError: null })
    return HttpResponse.json(m)
  }),
  http.post('/api/admin/jobs/deadline-check', () =>
    guard('jobs.run') ?? HttpResponse.json<Schemas['JobResultDto']>({ job: 'deadline-check', startedAt: now(), messagesQueued: 3 }),
  ),

  // ---- dashboard ----
  http.get('/api/dashboard/machines', ({ request }) => {
    const g = guard('dashboard.read')
    if (g) return g
    const date = new URL(request.url).searchParams.get('date') ?? db.MOCK_TODAY
    const days = [-2, -1, 0, 1, 2].map((n) => db.addDays(date, n))
    const machines = ['LU1', 'LU2', 'LU3', 'LU4', 'LU5']
    const cells: Schemas['MachineDayCellDto'][] = []
    for (const day of days) {
      const wd = new Date(day + 'T00:00:00Z').getUTCDay()
      const weekend = wd === 0 || wd === 6
      machines.forEach((m, i) => {
        const h = (Number(day.slice(8)) * 7 + i * 13) % 17
        cells.push({
          machine: m, day, treatedPatients: weekend ? 0 : 28 + h + (i === 2 ? -10 : 0), operatingHours: weekend ? 0 : Math.round((9 + (h % 5) * 0.7) * 10) / 10,
          interrupted: weekend ? 0 : h % 3, stereotactic: weekend ? 0 : i === 3 ? 4 + (h % 3) : h % 2, paediatric: weekend ? 0 : i === 0 ? 2 : 0, newSetups: weekend ? 0 : 3 + (h % 4),
        })
      })
    }
    return HttpResponse.json<Schemas['MachineDashboardDto']>({
      date, days, machines, cells,
      metrics: [
        { code: 'treatedPatients', displayName: 'Ošetření pacienti', unit: 'pac.' },
        { code: 'operatingHours', displayName: 'Provozní hodiny', unit: 'h' },
        { code: 'newSetups', displayName: 'Nová nastavení', unit: 'pac.' },
        { code: 'stereotactic', displayName: 'Stereotaxe', unit: 'pac.' },
        { code: 'paediatric', displayName: 'Děti', unit: 'pac.' },
        { code: 'interrupted', displayName: 'Přerušení', unit: '×' },
      ],
    })
  }),

  // ---- data issues, migration ----
  http.get('/api/data-issues', ({ request }) => {
    const g = guard('dataissues.manage')
    if (g) return g
    const status = new URL(request.url).searchParams.get('status')
    return HttpResponse.json(db.dataIssues.filter((d) => !status || d.status === status))
  }),
  http.post('/api/data-issues/:id/resolve', async ({ request, params }) => {
    const g = guard('dataissues.manage')
    if (g) return g
    const d = db.dataIssues.find((x) => x.id === Number(params.id))
    if (!d) return problem(404, 'Not found')
    const b = (await request.json()) as Schemas['ResolveDataIssueRequest']
    if (d.rule === 'DuplicateCourseNumber' && !b.note?.trim())
      return problem(409, 'StillCollides', 'Kurz stále koliduje s jiným kurzem stejného čísla. Nejprve ho přečíslujte.')
    Object.assign(d, { status: 'Resolved', resolvedAt: now(), resolvedByName: actor(), resolutionNote: b.note })
    return HttpResponse.json(d)
  }),
  http.get('/api/admin/migration-report', () =>
    guard('dataissues.manage') ??
    HttpResponse.json<Schemas['MigrationReportDto']>({
      runId: 1, startedAt: '2026-09-13T06:00:00Z', finishedAt: '2026-09-13T06:00:14Z', succeeded: true,
      tables: [
        { legacyTable: 'Pacient', table: 'Patients', rowsRead: 104, rowsWritten: 104 },
        { legacyTable: 'Serie', table: 'Series', rowsRead: 116, rowsWritten: 116 },
        { legacyTable: 'Kurz', table: 'Courses', rowsRead: 96, rowsWritten: 96 },
        { legacyTable: 'Lekar + Fyzik', table: 'Users', rowsRead: 41, rowsWritten: 41 },
        { legacyTable: 'Lokalita', table: 'Sites', rowsRead: 24, rowsWritten: 24 },
        { legacyTable: 'Technika', table: 'Techniques', rowsRead: 9, rowsWritten: 9 },
        { legacyTable: 'Urychlovac', table: 'Machines', rowsRead: 10, rowsWritten: 10 },
      ],
      issuesByRule: [
        { rule: 'DuplicateCourseNumber', displayName: 'Duplicitní číslo kurzu', count: 4 },
        { rule: 'CourseSeriesMismatch', displayName: 'Kurz nepatří k sérii', count: 1 },
      ],
      observations: [
        { rule: 'SeriesWithoutC1', displayName: 'Série číslovaná od C2+', count: 12 },
        { rule: 'SeriesWithoutCourse', displayName: 'Série bez kurzu', count: 26 },
        { rule: 'StartWithoutContouring', displayName: 'Zahájení bez data zakreslení', count: 31 },
      ],
    }),
  ),
]
