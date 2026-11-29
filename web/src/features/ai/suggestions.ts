import { useQuery } from '@tanstack/react-query'
import { useRouterState } from '@tanstack/react-router'
import { api, unwrap, type Schemas } from '../../app/api'
import { useMe } from '../../app/auth'
import { dashboardDay } from '../dashboard/data'

type Step = Schemas['WorkflowStep']

/** „<Příjmení> má hotov… <krok>“: the step in the accusative with the matching adjective, so any surname fits. */
const DONE_PHRASE: Partial<Record<Step, string>> = {
  DataDownload: 'hotové stažení dat',
  Contouring: 'hotovou konturaci',
  Planning: 'hotové plánování',
  Verification: 'hotové ověření (QA)',
  RecordAndVerify: 'hotové zadání do R&V',
  Start: 'hotové zahájení',
}

/** „Kdo má <krok>?“ / „Dokonči <krok>“: the step in the accusative. */
const STEP_ACC: Record<Step, string> = {
  CtSimulation: 'CT simulaci',
  DataDownload: 'stažení dat',
  Contouring: 'konturaci',
  Planning: 'plánování',
  Verification: 'ověření (QA)',
  RecordAndVerify: 'zadání do R&V',
  Start: 'zahájení',
}

const MAX = 3
const STALE_MS = 30_000

/**
 * Starter prompts for an empty conversation, built from what is in the app right now: the page the person is on,
 * their role, and the series, CT records and machines that actually exist. A question is offered only when it has
 * an answer (no „konturace po termínu“ when there are none), and an action names a real patient whose open step is
 * this person's. Read-only questions first; at most one action.
 */
export function useSuggestions(enabled: boolean): string[] {
  const path = useRouterState({ select: (r) => r.location.pathname })
  const { data: me } = useMe()
  const role = me?.roleName
  const seriesId = Number(/^\/series\/(\d+)/.exec(path)?.[1]) || null
  const area = seriesId ? 'series' : path.startsWith('/dashboard') ? 'dashboard' : path.startsWith('/import') ? 'import' : path.startsWith('/admin') ? 'admin' : 'overview'

  const series = useQuery({
    queryKey: ['ai-suggestions', 'series', seriesId],
    queryFn: () => unwrap(api.GET('/api/series/{id}', { params: { path: { id: seriesId! } } })),
    enabled: enabled && !!seriesId,
    staleTime: STALE_MS,
  })
  const mine = useQuery({
    queryKey: ['ai-suggestions', 'mine', me?.id],
    queryFn: () => unwrap(api.GET('/api/series', { params: { query: { filter: 'Mine', sort: 'StartDate', pageSize: 20 } } })),
    enabled: enabled && area === 'overview' && !!me,
    staleTime: STALE_MS,
  })
  const intake = useQuery({
    queryKey: ['ai-suggestions', 'intake'],
    queryFn: () => unwrap(api.GET('/api/intake', { params: { query: { status: 'Pending' } } })),
    enabled: enabled && area === 'import',
    staleTime: STALE_MS,
  })
  // The day the dashboard shows (?den=…, else today), the same one the machineDay tool answers for.
  const shownDay = useRouterState({ select: (r) => new URLSearchParams(r.location.searchStr).get('den') })
  const machines = useQuery({
    queryKey: ['ai-suggestions', 'machines', shownDay],
    queryFn: async () => {
      const day = dashboardDay(shownDay)
      const res = await unwrap(api.GET('/api/dashboard/machines', { params: { query: { date: day } } }))
      return res.cells.filter((c) => c.day === day)
    },
    enabled: enabled && area === 'dashboard',
    staleTime: STALE_MS,
  })

  const out: string[] = []
  const add = (s: string | null | undefined | false) => {
    if (s && !out.includes(s)) out.push(s)
  }

  if (area === 'series') {
    const s = series.data
    const open = s?.steps.find((st) => st.status === 'Open')
    add(s ? `Co u série ${s.code} ještě zbývá?` : 'Co u této série ještě zbývá?')
    if (s && open) {
      const canFinish = role === 'Admin' || (open.responsibleRole && open.responsibleRole === role)
      add(canFinish && (!open.assigneeUserId || open.assigneeUserId === me?.id) && `Dokonči ${STEP_ACC[open.step]}`)
      add(`Kdo má ${STEP_ACC[open.step]}?`)
    }
    add(s?.startDate && 'Posuň zahájení o týden')
  } else if (area === 'dashboard') {
    const active = (machines.data ?? []).filter((c) => c.treatedPatients > 0)
    const busiest = [...active].sort((a, b) => b.remainingPatients - a.remainingPatients)[0]
    add(busiest && `Jak je na tom ${busiest.machine}?`)
    add(active.length > 0 && 'Kolik je odzářeno a kolik zbývá?')
    // Nothing runs on the day shown (a weekend, a holiday): point at the days that have data instead.
    add(machines.data && active.length === 0 && 'Jak to vypadalo předchozí pracovní den?')
    add('Jak to vypadá další pracovní den?')
  } else if (area === 'import') {
    const n = intake.data?.length ?? 0
    add(n > 0 && 'Co čeká na potvrzení z CT?')
    add(n > 0 && 'Které záznamy z CT jsou bezpečné potvrdit?')
  } else if (area === 'admin') {
    add('Co je na této stránce?')
  } else {
    const items = mine.data?.items ?? []
    const kpis = mine.data?.kpis
    // An action on a real patient: the nearest-start series whose open step is mine and that my role finishes.
    const next = items.find((i) => i.currentStep && DONE_PHRASE[i.currentStep] && i.currentAssigneeUserId === me?.id)
    add(next?.currentStep && `${next.lastName} má ${DONE_PHRASE[next.currentStep]}`)
    add(items.length > 0 && 'Co mám dnes na stole?')
    if (kpis) {
      add(role === 'Physician' && kpis.contouringOverdue > 0 && 'Které konturace jsou po termínu?')
      add(role !== 'Physician' && kpis.waitingForPlanner > 0 && 'Které série čekají na plánování?')
      add(kpis.startingWithin3Days > 0 && 'Co začíná ozařování do tří dnů?')
    }
    add('Ukaž mi kanban')
  }

  return out.slice(0, MAX)
}
