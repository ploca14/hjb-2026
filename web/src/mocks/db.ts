/**
 * In-memory mock database for MSW (dev only, VITE_MOCKS=1). Shaped like the MOÚ pack data.
 * Delete the whole src/mocks folder once all real endpoints exist.
 */
import type { Schemas } from '../app/api'

type WorkflowStep = Schemas['WorkflowStep']
type StepStatus = Schemas['StepStatus']

export const MOCK_TODAY = '2026-09-14'

// ---------- dates ----------
const HOLIDAYS = new Set(['2026-09-28', '2026-10-28', '2026-11-17', '2026-12-24', '2026-12-25', '2026-12-26'])
export const addDays = (iso: string, n: number) => {
  const d = new Date(iso + 'T00:00:00Z')
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}
const isWorkingDay = (iso: string) => {
  const wd = new Date(iso + 'T00:00:00Z').getUTCDay()
  return wd !== 0 && wd !== 6 && !HOLIDAYS.has(iso)
}
const addWorkingDays = (iso: string, n: number) => {
  let d = iso
  while (n > 0) {
    d = addDays(d, 1)
    if (isWorkingDay(d)) n--
  }
  return d
}
const previousWorkingDay = (iso: string) => {
  let d = addDays(iso, -1)
  while (!isWorkingDay(d)) d = addDays(d, -1)
  return d
}
export const daysBetween = (a: string, b: string) =>
  Math.round((new Date(b + 'T00:00:00Z').getTime() - new Date(a + 'T00:00:00Z').getTime()) / 86_400_000)
const ts = (iso: string, h = 9, m = 0) => `${iso}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00Z`

// deterministic random
let seed = 20260914
const rnd = () => {
  seed |= 0
  seed = (seed + 0x6d2b79f5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}
const pick = <T,>(arr: T[]) => arr[Math.floor(rnd() * arr.length)]

// ---------- roles, permissions, users ----------
export const permissions: Schemas['PermissionDto'][] = [
  { code: 'series.read', group: 'Série', displayName: 'Zobrazit pacienty a série' },
  { code: 'series.edit', group: 'Série', displayName: 'Zakládat a upravovat pacienty, série a kurzy' },
  { code: 'series.assign', group: 'Série', displayName: 'Přiřazovat pracovníky ke krokům' },
  { code: 'step.complete', group: 'Série', displayName: 'Dokončovat kroky své role' },
  { code: 'step.override', group: 'Série', displayName: 'Dokončovat kroky jakékoli role' },
  { code: 'archive.manage', group: 'Série', displayName: 'Archivovat série' },
  { code: 'intake.read', group: 'Import', displayName: 'Zobrazit import z CT' },
  { code: 'intake.confirm', group: 'Import', displayName: 'Potvrzovat a zamítat import' },
  { code: 'dashboard.read', group: 'Provoz', displayName: 'Zobrazit provoz LU1–LU5' },
  { code: 'users.manage', group: 'Správa', displayName: 'Spravovat uživatele' },
  { code: 'roles.manage', group: 'Správa', displayName: 'Spravovat role a oprávnění' },
  { code: 'dataissues.manage', group: 'Správa', displayName: 'Spravovat datové chyby a migraci' },
  { code: 'outbox.read', group: 'Správa', displayName: 'Zobrazit odchozí zprávy (ARIA, e-mail)' },
  { code: 'outbox.manage', group: 'Správa', displayName: 'Znovu odeslat odchozí zprávy' },
  { code: 'jobs.run', group: 'Správa', displayName: 'Ručně spouštět úlohy' },
]

export type MockRole = Omit<Schemas['RoleDto'], 'userCount'>
export const roles: MockRole[] = [
  {
    id: 1,
    name: 'Physician',
    displayName: 'Lékař',
    description: 'Konturace cílových objemů',
    isSystem: true,
    permissions: ['series.read', 'series.edit', 'series.assign', 'step.complete', 'intake.read', 'dashboard.read'],
  },
  {
    id: 2,
    name: 'MedicalPhysicist',
    displayName: 'Radiologický fyzik',
    description: 'Stažení dat, plánování, QA, R&V',
    isSystem: true,
    permissions: [
      'series.read', 'series.edit', 'series.assign', 'step.complete', 'archive.manage',
      'intake.read', 'intake.confirm', 'dashboard.read', 'outbox.read',
    ],
  },
  { id: 3, name: 'Admin', displayName: 'Administrátor', description: null, isSystem: true, permissions: permissions.map((p) => p.code) },
]

export type MockUser = Omit<Schemas['UserDto'], 'roleName' | 'roleDisplayName' | 'displayName' | 'canLogin'> & {
  preferredView: string | null
}
let nextUserId = 1
const u = (lastName: string, firstName: string, roleId: number, userName: string | null, externalId: string | null, legacyKey: string | null): MockUser => ({
  id: nextUserId++, userName, firstName, lastName, email: userName ? `${userName}@mou.example` : null, roleId,
  externalId, isActive: true, legacyKey, preferredView: null,
})
export const users: MockUser[] = [
  u('Procházka', 'Tomáš', 2, 'fyzik', 'FY030', 'Fyzik:30'),
  u('Novák', 'Jan', 1, 'lekar', 'DR017', 'Lekar:7'),
  u('Správce', 'Systému', 3, 'admin', null, null),
  u('Dvořáková', 'Eva', 1, null, 'DR021', 'Lekar:3'),
  u('Svoboda', 'Petr', 1, null, 'DR008', 'Lekar:5'),
  u('Černá', 'Lucie', 1, null, 'DR033', 'Lekar:9'),
  u('Kučerová', 'Hana', 2, null, 'FY012', 'Fyzik:12'),
  u('Veselý', 'Martin', 2, null, 'FY014', 'Fyzik:14'),
  u('Horáková', 'Jana', 2, null, 'FY021', 'Fyzik:21'),
]
export const displayName = (x: { lastName: string; firstName: string }) => `${x.lastName} ${x.firstName}`
export const roleOf = (user: MockUser) => roles.find((r) => r.id === user.roleId)!
export const userDto = (x: MockUser): Schemas['UserDto'] => {
  const r = roleOf(x)
  return {
    id: x.id, userName: x.userName, firstName: x.firstName, lastName: x.lastName, displayName: displayName(x),
    email: x.email, roleId: x.roleId, roleName: r.name, roleDisplayName: r.displayName, externalId: x.externalId,
    isActive: x.isActive, canLogin: !!x.userName, legacyKey: x.legacyKey,
  }
}
export const meDto = (x: MockUser): Schemas['MeDto'] => {
  const r = roleOf(x)
  return {
    id: x.id, userName: x.userName ?? '', displayName: displayName(x), firstName: x.firstName, lastName: x.lastName,
    roleId: r.id, roleName: r.name, roleDisplayName: r.displayName, permissions: [...r.permissions], preferredView: x.preferredView,
  }
}
export const userName = (id: number | null) => {
  const x = users.find((y) => y.id === id)
  return x ? displayName(x) : null
}
export const physicians = () => users.filter((x) => roleOf(x).name === 'Physician' && x.isActive)
export const physicists = () => users.filter((x) => roleOf(x).name === 'MedicalPhysicist' && x.isActive)

// ---------- lookups ----------
export const sites: Schemas['LookupItemDto'][] = [
  'hlava - mozek', 'hlava - jiné', 'head&neck', 'hrudník - plíce', 'mamma', 'mamma+LU', 'břicho - jiné',
  'břicho - játra', 'pánev - prostata', 'pánev - GYN', 'pánev - rektum', 'kosti', 'jiné',
].map((name, i) => ({ id: i + 1, name, note: null, isActive: true }))
export const techniques: Schemas['TechniqueLookupDto'][] = [
  { id: 1, name: '3DCRT', note: '3-D conformal radiation therapy', planningDays: 3, requiresVerification: false, isActive: true },
  { id: 2, name: 'IMRT', note: 'Intensity-modulated radiation therapy', planningDays: 5, requiresVerification: true, isActive: true },
  { id: 3, name: 'RA', note: 'RapidArc', planningDays: 5, requiresVerification: true, isActive: true },
  { id: 4, name: 'SBRT', note: 'Stereotactic body radiation therapy', planningDays: 5, requiresVerification: true, isActive: true },
  { id: 5, name: 'SRS', note: 'Stereotactic radiosurgery', planningDays: 0, requiresVerification: true, isActive: true },
]
export const machines: Schemas['LookupItemDto'][] = ['LU1', 'LU2', 'LU3', 'LU4', 'LU5'].map((name, i) => ({
  id: i + 1, name, note: 'TrueBeam', isActive: true,
}))

export const stepDefs: Schemas['StepDefinitionDto'][] = [
  { step: 'CtSimulation', order: 1, displayName: 'CT simulace', shortCode: 'CT', responsibleRole: null, scope: 'Series', isReportedToAria: false, deadlineRule: 'None' },
  { step: 'DataDownload', order: 2, displayName: 'Stažení dat', shortCode: 'S', responsibleRole: 'MedicalPhysicist', scope: 'Series', isReportedToAria: true, deadlineRule: 'CtSimulationPlusOneWorkingDay' },
  { step: 'Contouring', order: 3, displayName: 'Konturace', shortCode: 'K', responsibleRole: 'Physician', scope: 'Series', isReportedToAria: true, deadlineRule: 'ContouringDate' },
  { step: 'Planning', order: 4, displayName: 'Plánování', shortCode: 'P', responsibleRole: 'MedicalPhysicist', scope: 'Series', isReportedToAria: true, deadlineRule: 'ContouringPlusPlanningDays' },
  { step: 'Verification', order: 5, displayName: 'Ověření (QA)', shortCode: 'O', responsibleRole: 'MedicalPhysicist', scope: 'Course', isReportedToAria: false, deadlineRule: 'RecordAndVerifyDate' },
  { step: 'RecordAndVerify', order: 6, displayName: 'Zadání do R&V (OVS)', shortCode: 'V', responsibleRole: 'MedicalPhysicist', scope: 'Series', isReportedToAria: false, deadlineRule: 'RecordAndVerifyDate' },
  { step: 'Start', order: 7, displayName: 'Zahájení', shortCode: 'Z', responsibleRole: 'MedicalPhysicist', scope: 'Series', isReportedToAria: false, deadlineRule: 'StartDate' },
]
const def = (s: WorkflowStep) => stepDefs.find((d) => d.step === s)!

// ---------- patients, series, courses, steps ----------
export type MockPatient = { id: number; birthNumber: string; lastName: string; firstName: string }
export type MockCourse = {
  id: number; seriesId: number; number: number; legacyCode: string | null; siteId: number | null; techniqueId: number | null
  machineId: number | null; isPlanned: boolean; isVerified: boolean; isActive: boolean; note: string | null; hasOpenDataIssue: boolean
}
export type MockStep = {
  id: number; seriesId: number; courseId: number | null; step: WorkflowStep; status: StepStatus
  assigneeUserId: number | null; dueDate: string | null; completedAt: string | null; completedByUserId: number | null
}
export type MockSeries = {
  id: number; patientId: number; number: number; legacyCode: string | null; ctSimulationDate: string | null
  contouringDate: string | null; startDate: string | null; isArchived: boolean; note: string | null
  hasOpenDataIssue: boolean; createdAt: string
}

export const patients: MockPatient[] = []
export const series: MockSeries[] = []
export const courses: MockCourse[] = []
export const steps: MockStep[] = []
export const events: (Schemas['EventDto'] & { seriesId: number | null })[] = []
export const outbox: Schemas['OutboxMessageDto'][] = []
export const dataIssues: Schemas['DataIssueDto'][] = []
export const intake: Schemas['IntakeRecordDto'][] = []
export const batches: Schemas['IntakeBatchDto'][] = []

let ids = { patient: 1, series: 1, course: 1, step: 1, event: 1, outbox: 1, intake: 1 }

const female: [string, string][] = [
  ['Al-Ahmad', 'Taťána'], ['Balážová', 'Ivana'], ['Balogová', 'Marie'], ['Bondarenko', 'Jitka'], ['Čeliková', 'Bohdana'],
  ['Dumitru', 'Drahomíra'], ['Enkhbat', 'Květoslava'], ['Haddad', 'Jana'], ['Hotak', 'Alena'], ['Ibrahim', 'Jiřina'],
  ['Ivanovová', 'Zdeňka'], ['Kaya', 'Hana'], ['Khalil', 'Libuše'], ['Melnyk', 'Eva'], ['Novikov', 'Martina'],
  ['Wilsonová', 'Helena'], ['Tran', 'Hana'], ['Phan', 'Jana'], ['Ozdemir', 'Hanna'], ['Mitchell', 'Libuše'],
]
const male: [string, string][] = [
  ['Batbayar', 'František'], ['Becker', 'Aleš'], ['Becker', 'Bedřich'], ['Bui', 'Jaroslav'], ['Čelik', 'Petr'],
  ['Dąbrowski', 'Martin'], ['Demir', 'Oliver'], ['Gheorghe', 'Petr'], ['Hassan', 'Jiří'], ['Hoffmann', 'Eduard'],
  ['Horváth', 'Marek'], ['Kaya', 'Tomáš'], ['Khalil', 'Zdeněk'], ['Nagy', 'Josef'], ['Šimko', 'Martin'],
  ['Wardak', 'Jaroslav'], ['Yilmaz', 'Libor'], ['Smirnov', 'Vlastimil'], ['Kowalski', 'Zdeněk'], ['Stan', 'Štěpán'],
]
const birthNumber = (isFemale: boolean) => {
  for (;;) {
    const yy = 30 + Math.floor(rnd() * 65)
    const mm = 1 + Math.floor(rnd() * 12) + (isFemale ? 50 : 0)
    const dd = 1 + Math.floor(rnd() * 28)
    const base = `${String(yy).padStart(2, '0')}${String(mm).padStart(2, '0')}${String(dd).padStart(2, '0')}`
    const tail = Math.floor(rnd() * 1000)
    for (let c = 0; c < 10; c++) {
      const n = `${base}${String(tail).padStart(3, '0')}${c}`
      if (Number(n) % 11 === 0 && !patients.some((p) => p.birthNumber === n)) return n
    }
  }
}

export const seriesCode = (s: MockSeries) => `C${s.number}`
export const courseCode = (c: MockCourse) => `C${series.find((s) => s.id === c.seriesId)!.number}.${c.number}`
export const rvDate = (s: MockSeries) => (s.startDate ? previousWorkingDay(s.startDate) : null)

/** Due dates per CONTRACTS § 2. */
export function recalcDueDates(s: MockSeries) {
  const rv = rvDate(s)
  const cs = courses.filter((c) => c.seriesId === s.id && c.isActive)
  const planDays = Math.max(0, ...cs.map((c) => techniques.find((t) => t.id === c.techniqueId)?.planningDays ?? 0))
  for (const st of steps.filter((x) => x.seriesId === s.id)) {
    switch (st.step) {
      case 'DataDownload': st.dueDate = s.ctSimulationDate ? addWorkingDays(s.ctSimulationDate, 1) : null; break
      case 'Contouring': st.dueDate = s.contouringDate; break
      case 'Planning': {
        const d = s.contouringDate ? addWorkingDays(s.contouringDate, planDays) : null
        st.dueDate = d && rv && rv < d ? rv : d
        break
      }
      case 'Verification': case 'RecordAndVerify': st.dueDate = rv; break
      case 'Start': st.dueDate = s.startDate; break
      default: st.dueDate = null
    }
  }
}

/** First order level with an unfinished step is Open, later ones Pending. */
export function recalcStatuses(seriesId: number) {
  const ss = steps.filter((x) => x.seriesId === seriesId).sort((a, b) => def(a.step).order - def(b.step).order)
  let openOrder: number | null = null
  for (const st of ss) {
    if (st.status === 'Done' || st.status === 'NotApplicable') continue
    const o = def(st.step).order
    if (openOrder === null) openOrder = o
    st.status = o === openOrder ? 'Open' : 'Pending'
  }
}

export function addEvent(e: Omit<Schemas['EventDto'], 'id' | 'changes' | 'reason'> & Partial<Schemas['EventDto']> & { seriesId: number | null }) {
  const ev = { changes: [], reason: null, ...e, id: ids.event++ }
  events.push(ev)
  return ev
}

export function addOutbox(m: Omit<Schemas['OutboxMessageDto'], 'id'>) {
  const msg = { ...m, id: ids.outbox++ }
  outbox.push(msg)
  return msg
}

/** ARIA + e-mail side effects of an assignment (CONTRACTS § 6). */
export function notifyAssignment(st: MockStep, at: string) {
  const s = series.find((x) => x.id === st.seriesId)!
  const p = patients.find((x) => x.id === s.patientId)!
  const name = userName(st.assigneeUserId)
  if (!name) return
  const d = def(st.step)
  if (d.isReportedToAria) {
    const physician = d.responsibleRole === 'Physician'
    addOutbox({
      channel: physician ? 'AriaApi' : 'AriaBatchFile', messageType: 'AssignmentNotice', status: 'Pending', attempts: 0,
      createdAt: at, nextAttemptAt: at, sentAt: null, lastError: null, seriesId: s.id,
      summary: `${d.displayName} ${seriesCode(s)} → ${name}`,
      payload: JSON.stringify({ action: st.step, patient: { birthNumber: p.birthNumber, lastName: p.lastName, firstName: p.firstName }, series: { id: s.id, code: seriesCode(s) }, worker: { userId: st.assigneeUserId, name }, actionAt: at }, null, 2),
    })
  }
  addOutbox({
    channel: 'Email', messageType: 'StepHandover', status: 'Pending', attempts: 0, createdAt: at, nextAttemptAt: at,
    sentAt: null, lastError: null, seriesId: s.id, summary: `E-mail: ${d.displayName} ${seriesCode(s)} pro ${name}`,
    payload: JSON.stringify({ to: name, subject: `RT-CareFlow: ${d.displayName} ${seriesCode(s)}`, link: `/series/${s.id}` }, null, 2),
  })
}

export function createSeries(patientId: number, number: number, ct: string | null, contouring: string | null, start: string | null, note: string | null, createdAt: string) {
  const s: MockSeries = {
    id: ids.series++, patientId, number, legacyCode: null, ctSimulationDate: ct, contouringDate: contouring,
    startDate: start, isArchived: false, note, hasOpenDataIssue: false, createdAt,
  }
  series.push(s)
  for (const d of stepDefs) {
    if (d.scope === 'Course') continue
    steps.push({
      id: ids.step++, seriesId: s.id, courseId: null, step: d.step, status: d.step === 'CtSimulation' && ct ? 'Done' : 'Pending',
      assigneeUserId: null, dueDate: null, completedAt: d.step === 'CtSimulation' && ct ? ts(ct, 8) : null, completedByUserId: null,
    })
  }
  recalcStatuses(s.id)
  recalcDueDates(s)
  return s
}

export function addCourse(s: MockSeries, number: number, siteId: number | null, techniqueId: number | null, machineId: number | null, note: string | null = null) {
  const c: MockCourse = {
    id: ids.course++, seriesId: s.id, number, legacyCode: null, siteId, techniqueId, machineId, isPlanned: false,
    isVerified: false, isActive: true, note, hasOpenDataIssue: false,
  }
  courses.push(c)
  const tech = techniques.find((t) => t.id === techniqueId)
  steps.push({
    id: ids.step++, seriesId: s.id, courseId: c.id, step: 'Verification',
    status: tech && !tech.requiresVerification ? 'NotApplicable' : 'Pending', assigneeUserId: null, dueDate: null,
    completedAt: null, completedByUserId: null,
  })
  recalcStatuses(s.id)
  recalcDueDates(s)
  return c
}

export function addPatient(birthNumber: string, lastName: string, firstName: string) {
  const p = { id: ids.patient++, birthNumber, lastName, firstName }
  patients.push(p)
  return p
}

// ---------- generate the fixture ----------
function seed0() {
  const people = [...female.map((x) => [...x, true] as const), ...male.map((x) => [...x, false] as const)]
  people.sort(() => rnd() - 0.5)
  const notes = [null, null, null, null, 'nové CT', 'bez op', 'LU3, nové CT', 'posunuta na přání', 'SBRT na 11.9.', '? řešit, upřesnit zahájení', 'X']
  let i = 0
  for (const [lastName, firstName, isFemale] of people) {
    const p = addPatient(birthNumber(isFemale), lastName, firstName)
    const seriesCount = rnd() < 0.15 ? 2 : 1
    for (let k = 0; k < seriesCount; k++) {
      i++
      const number = k === 0 ? (rnd() < 0.12 ? 2 : 1) : 2 + k
      // progress level: index of the first unfinished step (2..8, 8 = all done)
      const ct = addDays(MOCK_TODAY, -Math.floor(rnd() * 12) + 1)
      const missingContouring = rnd() < 0.1
      const contouring = missingContouring ? null : addWorkingDays(ct, 2 + Math.floor(rnd() * 3))
      const start = rnd() < 0.08 ? null : addWorkingDays(contouring ?? ct, 5 + Math.floor(rnd() * 5))
      const s = createSeries(p.id, number, ct, contouring, start, pick(notes), ts(ct, 8, 10))
      if (rnd() < 0.08) s.isArchived = true
      const courseCount = rnd() < 0.1 ? 0 : rnd() < 0.2 ? 2 : 1
      const siteId = pick(sites).id
      for (let c = 1; c <= courseCount; c++) {
        const tech = pick(techniques)
        addCourse(s, c, c === 1 ? siteId : pick(sites).id, tech.id, pick(machines).id)
      }
      // how far along it is, relative to the dates
      const daysSinceCt = daysBetween(ct, MOCK_TODAY)
      let level = 2 + Math.min(5, Math.max(0, Math.floor(daysSinceCt / 2) + Math.floor(rnd() * 3) - 1))
      if (missingContouring) level = Math.min(level, 3)
      if (s.isArchived) level = 8
      advance(s, level, i)
      // make some open steps late, so overdue highlights show up (as in the real pack)
      if (!s.isArchived && i % 4 === 1 && s.contouringDate && level <= 3) {
        s.contouringDate = addDays(MOCK_TODAY, -1 - (i % 3))
        recalcDueDates(s)
      } else if (!s.isArchived && i % 7 === 2 && level === 4) {
        s.contouringDate = addDays(MOCK_TODAY, -8)
        recalcDueDates(s)
      }
    }
  }
}

function advance(s: MockSeries, level: number, i: number) {
  const phys = physicists()
  const docs = physicians()
  const ss = steps.filter((x) => x.seriesId === s.id)
  const by = (st: WorkflowStep) => ss.filter((x) => x.step === st)
  const assignee = (st: WorkflowStep) => (def(st).responsibleRole === 'Physician' ? docs[i % docs.length] : phys[(i + def(st).order) % phys.length]).id
  for (const d of stepDefs) {
    if (d.step === 'CtSimulation') continue
    for (const st of by(d.step)) {
      if (st.status === 'NotApplicable') continue
      if (d.order < level) {
        st.status = 'Done'
        st.assigneeUserId = assignee(d.step)
        const at = ts(st.dueDate && st.dueDate <= MOCK_TODAY ? st.dueDate : addDays(MOCK_TODAY, -1), 10 + d.order, 15)
        st.completedAt = at
        st.completedByUserId = st.assigneeUserId
        if (d.step === 'Planning') courses.filter((c) => c.seriesId === s.id).forEach((c) => (c.isPlanned = true))
        if (d.step === 'Verification' && st.courseId) courses.find((c) => c.id === st.courseId)!.isVerified = true
        addEvent({ seriesId: s.id, occurredAt: ts(addDays(at.slice(0, 10), -1), 8, 30), actor: userName(st.assigneeUserId)!, type: 'StepAssigned', entityType: 'WorkflowStepState', entityId: st.id, summary: `${d.displayName}: přiřazeno ${userName(st.assigneeUserId)}` })
        addEvent({ seriesId: s.id, occurredAt: at, actor: userName(st.assigneeUserId)!, type: 'StepCompleted', entityType: 'WorkflowStepState', entityId: st.id, summary: `${d.displayName} dokončeno` })
      } else if (d.order === level || d.order === level + 1) {
        // open step: usually assigned; planner often assigned upfront (unless highlight case)
        const assign = d.step === 'Planning' ? rnd() < 0.55 : d.order === level && rnd() < 0.7
        if (assign) st.assigneeUserId = assignee(d.step)
      }
    }
  }
  recalcStatuses(s.id)
  if (s.contouringDate === null) by('Planning').forEach((x) => (x.assigneeUserId = null))
}

function seedSide() {
  // events for creation
  for (const s of series) {
    const p = patients.find((x) => x.id === s.patientId)!
    events.push({ id: ids.event++, seriesId: s.id, occurredAt: s.createdAt, actor: 'system:migration', type: 'SeriesCreated', entityType: 'Series', entityId: s.id, summary: `Série ${seriesCode(s)} založena (${p.lastName})`, changes: [], reason: null })
  }
  // outbox: a mix of states
  const assigned = steps.filter((x) => x.assigneeUserId && def(x.step).isReportedToAria).slice(0, 14)
  assigned.forEach((st, k) => {
    notifyAssignment(st, ts(addDays(MOCK_TODAY, -(k % 4)), 8 + (k % 8), (k * 7) % 60))
  })
  outbox.forEach((m, k) => {
    if (k % 7 === 3) Object.assign(m, { status: 'Failed', attempts: 3, lastError: m.channel === 'Email' ? 'SMTP 421: služba dočasně nedostupná' : 'ARIA: 503 Service Unavailable (fail mode)', nextAttemptAt: ts(MOCK_TODAY, 12) })
    else if (k % 11 === 5) Object.assign(m, { status: 'Dead', attempts: 10, lastError: 'Timeout after 30 s' })
    else if (k % 5 !== 4) Object.assign(m, { status: 'Sent', attempts: 1, sentAt: m.createdAt.replace(':00Z', ':02Z'), nextAttemptAt: null })
  })
  // data issues as the pack (4 duplicate course numbers, 1 mismatch)
  const withCourse = courses.slice(0, 40)
  const issueTargets = [withCourse[3], withCourse[9], withCourse[17], withCourse[25]]
  let id = 1
  for (const c of issueTargets) {
    const s = series.find((x) => x.id === c.seriesId)!
    c.hasOpenDataIssue = true
    s.hasOpenDataIssue = true
    dataIssues.push({ id: id++, entityType: 'Course', entityId: c.id, seriesId: s.id, entityLabel: `${courseCode(c)} (${patients.find((p) => p.id === s.patientId)!.lastName})`, rule: 'DuplicateCourseNumber', ruleDisplayName: 'Duplicitní číslo kurzu', detail: `Série ${seriesCode(s)} má dva kurzy ${courseCode(c)}.`, status: 'Open', createdAt: ts('2026-09-13', 6), resolvedAt: null, resolvedByName: null, resolutionNote: null })
  }
  const mm = withCourse[30]
  const ms = series.find((x) => x.id === mm.seriesId)!
  mm.legacyCode = `C${ms.number + 1}.1`
  mm.hasOpenDataIssue = true
  dataIssues.push({ id: id++, entityType: 'Course', entityId: mm.id, seriesId: ms.id, entityLabel: `${mm.legacyCode} (${patients.find((p) => p.id === ms.patientId)!.lastName})`, rule: 'CourseSeriesMismatch', ruleDisplayName: 'Kurz nepatří k sérii', detail: `Kurz ${mm.legacyCode} je pod sérií ${seriesCode(ms)}; uložen jako ${courseCode(mm)}.`, status: 'Open', createdAt: ts('2026-09-13', 6), resolvedAt: null, resolvedByName: null, resolutionNote: null })

  // intake
  const inP = patients[4]
  const inS = series.find((x) => x.patientId === inP.id)!
  const rec = (src: 'Api' | 'CsvFolder', bn: string, ln: string, fn: string, code: string, ct: string, proposal: Schemas['IntakeProposal'], batchId: number | null, minutesAgo: number) =>
    intake.push({ id: ids.intake++, source: src, sourceSystem: src === 'Api' ? 'CT-SIM-01' : 'CT-SIM-CSV', requestId: src === 'Api' ? `req-${1000 + ids.intake}` : null, batchId, receivedAt: new Date(Date.parse(ts(MOCK_TODAY, 9)) - minutesAgo * 60000).toISOString(), birthNumber: bn, lastName: ln, firstName: fn, courseCode: code, ctSimulationDate: ct, status: 'Pending', proposal, error: null, resolvedAt: null, resolvedByName: null, patientId: null, seriesId: null })
  batches.push({ id: 1, fileName: 'ct-2026-09-14-0700.csv', receivedAt: ts(MOCK_TODAY, 7), status: 'Processed', rowsRead: 3, rowsAccepted: 3, error: null })
  batches.push({ id: 2, fileName: 'ct-2026-09-13-1500.csv', receivedAt: ts('2026-09-13', 15), status: 'Failed', rowsRead: 0, rowsAccepted: 0, error: 'Řádek 2: neplatné datum CtSimDate "31.09.2026"' })
  rec('Api', '6002144387', 'Pokorná', 'Věra', 'C1.1', MOCK_TODAY, 'NewPatientAndSeries', null, 12)
  rec('CsvFolder', '7511230429', 'Marek', 'Ondřej', 'C1.1', MOCK_TODAY, 'NewPatientAndSeries', 1, 120)
  rec('CsvFolder', inP.birthNumber, inP.lastName, inP.firstName, `C${inS.number + 1}.1`, MOCK_TODAY, 'ExistingPatientNewSeries', 1, 120)
  rec('CsvFolder', inP.birthNumber, inP.lastName, inP.firstName, `C${inS.number}.1`, inS.ctSimulationDate!, 'SeriesExists', 1, 120)
  const done = intake.push({ ...intake[0], id: ids.intake++, birthNumber: patients[0].birthNumber, lastName: patients[0].lastName, firstName: patients[0].firstName, courseCode: 'C1.1', status: 'Confirmed', proposal: 'NewPatientAndSeries', receivedAt: ts('2026-09-10', 8), resolvedAt: ts('2026-09-10', 9), resolvedByName: 'Procházka Tomáš', patientId: patients[0].id, seriesId: series[0].id, requestId: 'req-0990' })
  void done
}

seed0()
seedSide()

export const nextIds = ids
export const resetIds = (n: typeof ids) => (ids = n)

// ---------- DTO builders ----------
const isLate = (st: MockStep) => st.status === 'Open' && !!st.dueDate && st.dueDate < MOCK_TODAY

export function courseDto(c: MockCourse): Schemas['CourseDto'] {
  const t = techniques.find((x) => x.id === c.techniqueId)
  return {
    id: c.id, number: c.number, code: courseCode(c), legacyCode: c.legacyCode, siteId: c.siteId,
    siteName: sites.find((x) => x.id === c.siteId)?.name ?? null, techniqueId: c.techniqueId, techniqueName: t?.name ?? null,
    requiresVerification: t?.requiresVerification ?? true, machineId: c.machineId,
    machineName: machines.find((x) => x.id === c.machineId)?.name ?? null, isPlanned: c.isPlanned, isVerified: c.isVerified,
    isActive: c.isActive, note: c.note, hasOpenDataIssue: c.hasOpenDataIssue,
  }
}

function highlights(s: MockSeries, ss: MockStep[]): Schemas['SeriesHighlightsDto'] {
  const planning = ss.find((x) => x.step === 'Planning')
  return {
    missingContouringDate: !s.contouringDate,
    missingPlanner: !!s.contouringDate && !planning?.assigneeUserId,
    hasOverdueStep: ss.some(isLate),
  }
}

const currentStep = (ss: MockStep[]) =>
  ss.filter((x) => x.status === 'Open').sort((a, b) => def(a.step).order - def(b.step).order)[0] ?? null

export function stepSummaries(ss: MockStep[]): Schemas['StepSummaryDto'][] {
  return stepDefs.map((d) => {
    const group = ss.filter((x) => x.step === d.step)
    const agg: StepStatus =
      group.length === 0 ? 'NotApplicable'
        : group.some((x) => x.status === 'Open') ? 'Open'
          : group.some((x) => x.status === 'Pending') ? 'Pending'
            : group.every((x) => x.status === 'NotApplicable') ? 'NotApplicable' : 'Done'
    const first = group.find((x) => x.status === 'Open') ?? group[0]
    return {
      step: d.step, shortCode: d.shortCode, status: agg, isLate: group.some(isLate), dueDate: first?.dueDate ?? null,
      assigneeUserId: first?.assigneeUserId ?? null, assigneeName: userName(first?.assigneeUserId ?? null),
    }
  })
}

export function listItem(s: MockSeries): Schemas['SeriesListItemDto'] {
  const p = patients.find((x) => x.id === s.patientId)!
  const ss = steps.filter((x) => x.seriesId === s.id)
  const cur = currentStep(ss)
  const a = (st: WorkflowStep) => userName(ss.find((x) => x.step === st)?.assigneeUserId ?? null)
  return {
    id: s.id, patientId: p.id, birthNumber: p.birthNumber, lastName: p.lastName, firstName: p.firstName, number: s.number,
    code: seriesCode(s), legacyCode: s.legacyCode, ctSimulationDate: s.ctSimulationDate, contouringDate: s.contouringDate,
    recordAndVerifyDate: rvDate(s), startDate: s.startDate, daysToStart: s.startDate ? daysBetween(MOCK_TODAY, s.startDate) : null,
    isArchived: s.isArchived, note: s.note, dataDownloadedByName: a('DataDownload'), physicianName: a('Contouring'),
    plannerName: a('Planning'), currentStep: cur?.step ?? null, currentAssigneeUserId: cur?.assigneeUserId ?? null,
    currentAssigneeName: userName(cur?.assigneeUserId ?? null), steps: stepSummaries(ss),
    courses: courses.filter((c) => c.seriesId === s.id).map(courseDto), highlights: highlights(s, ss),
    hasOpenDataIssue: s.hasOpenDataIssue,
  }
}

export function detail(s: MockSeries): Schemas['SeriesDetailDto'] {
  const li = listItem(s)
  const ss = steps.filter((x) => x.seriesId === s.id)
  return {
    id: s.id, number: s.number, code: li.code, legacyCode: s.legacyCode,
    patient: { id: li.patientId, birthNumber: li.birthNumber, lastName: li.lastName, firstName: li.firstName },
    ctSimulationDate: s.ctSimulationDate, contouringDate: s.contouringDate, recordAndVerifyDate: li.recordAndVerifyDate,
    startDate: s.startDate, daysToStart: li.daysToStart, isArchived: s.isArchived, note: s.note, currentStep: li.currentStep,
    highlights: li.highlights, courses: li.courses,
    steps: ss
      .sort((a, b) => def(a.step).order - def(b.step).order || (a.courseId ?? 0) - (b.courseId ?? 0))
      .map((st) => {
        const d = def(st.step)
        const c = courses.find((x) => x.id === st.courseId)
        return {
          id: st.id, step: st.step, displayName: d.displayName, shortCode: d.shortCode, order: d.order, scope: d.scope,
          courseId: st.courseId, courseCode: c ? courseCode(c) : null, status: st.status, isLate: isLate(st),
          responsibleRole: d.responsibleRole, isReportedToAria: d.isReportedToAria, assigneeUserId: st.assigneeUserId,
          assigneeName: userName(st.assigneeUserId), dueDate: st.dueDate, completedAt: st.completedAt,
          completedByName: userName(st.completedByUserId),
        }
      }),
    dataIssues: dataIssues
      .filter((x) => x.seriesId === s.id)
      .map((x) => ({ id: x.id, entityType: x.entityType, entityId: x.entityId, rule: x.rule, detail: x.detail, status: x.status })),
  }
}

export const assignableUsers = (): Schemas['AssignableUserDto'][] =>
  users
    .filter((x) => x.isActive && roleOf(x).name !== 'Admin')
    .map((x) => ({ id: x.id, displayName: displayName(x), roleName: roleOf(x).name, roleDisplayName: roleOf(x).displayName, externalId: x.externalId }))

export const stepDef = def
export const stepIsLate = isLate
