import { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useRouterState } from '@tanstack/react-router'
import { api, unwrap, type Schemas } from '../../app/api'
import { useMe } from '../../app/auth'
import { P } from '../../app/permissions'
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

/** „<Krok> převezme <jméno>“: the step in the nominative. */
const STEP_NOM: Record<Step, string> = {
  CtSimulation: 'CT simulaci',
  DataDownload: 'Stažení dat',
  Contouring: 'Konturaci',
  Planning: 'Plánování',
  Verification: 'Ověření (QA)',
  RecordAndVerify: 'Zadání do R&V',
  Start: 'Zahájení',
}

/** „Dokonči všechny moje <kroky>“: plural with the matching pronoun. */
const ALL_MINE: Partial<Record<Step, string>> = {
  DataDownload: 'všechna moje stažení dat',
  Contouring: 'všechny moje konturace',
  Planning: 'všechna moje plánování',
  Verification: 'všechna moje ověření (QA)',
  RecordAndVerify: 'všechna moje zadání do R&V',
  Start: 'všechna moje zahájení',
}

const MAX = 4
const STALE_MS = 30_000

/** Bumped each time the bar opens empty, so every opening shows a different mix of what the assistant can do. */
let openings = 0

/** One candidate from the list, a different one on each opening; null when the list is empty. */
const pick = (list: (string | null | undefined | false)[], round: number) => {
  const ok = list.filter((s): s is string => !!s)
  return ok.length ? ok[round % ok.length] : null
}

/**
 * Starter prompts for an empty conversation, built from what is in the app right now: the page, the person's role
 * and the series, people, CT records and machines that actually exist. One prompt per kind of capability (an action
 * on a real patient, a question, a batch, a guided walkthrough), rotated on every opening so the whole range shows.
 * A prompt is offered only when it has a real answer.
 */
export function useSuggestions(enabled: boolean): string[] {
  const path = useRouterState({ select: (r) => r.location.pathname })
  const shownDay = useRouterState({ select: (r) => new URLSearchParams(r.location.searchStr).get('den') })
  const { data: me } = useMe()
  const role = me?.roleName
  const can = (p: string) => !!me?.permissions.includes(p)
  const seriesId = Number(/^\/series\/(\d+)/.exec(path)?.[1]) || null
  const area = seriesId ? 'series' : path.startsWith('/dashboard') ? 'dashboard' : path.startsWith('/import') ? 'import' : path.startsWith('/admin') ? 'admin' : 'overview'
  // A new round each time the bar opens empty (once, also under StrictMode's double effects).
  const [round, setRound] = useState(openings)
  const wasEnabled = useRef(false)
  useEffect(() => {
    if (enabled && !wasEnabled.current) setRound(++openings)
    wasEnabled.current = enabled
  }, [enabled])

  const series = useQuery({
    queryKey: ['ai-suggestions', 'series', seriesId],
    queryFn: () => unwrap(api.GET('/api/series/{id}', { params: { path: { id: seriesId! } } })),
    enabled: enabled && !!seriesId,
    staleTime: STALE_MS,
  })
  const mine = useQuery({
    queryKey: ['ai-suggestions', 'mine', me?.id],
    queryFn: () => unwrap(api.GET('/api/series', { params: { query: { filter: 'Mine', sort: 'StartDate', pageSize: 50 } } })),
    enabled: enabled && area === 'overview' && !!me,
    staleTime: STALE_MS,
  })
  const lookups = useQuery({
    queryKey: ['ai-suggestions', 'lookups'],
    queryFn: () => unwrap(api.GET('/api/lookups')),
    enabled: enabled && (area === 'overview' || area === 'series'),
    staleTime: 5 * 60_000,
  })
  const intake = useQuery({
    queryKey: ['ai-suggestions', 'intake'],
    queryFn: () => unwrap(api.GET('/api/intake', { params: { query: { status: 'Pending' } } })),
    enabled: enabled && (area === 'import' || area === 'overview') && can(P.intakeRead),
    staleTime: STALE_MS,
  })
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

  const slots: (string | null)[] = []
  const pendingCt = intake.data?.length ?? 0

  if (area === 'series') {
    const s = series.data
    const open = s?.steps.find((st) => st.status === 'Open')
    const canFinish = !!open && (role === 'Admin' || (!!open.responsibleRole && open.responsibleRole === role))
    const free = !!open && (!open.assigneeUserId || open.assigneeUserId === me?.id)
    // Someone real who could take the open step over: same role as the step, not its current assignee.
    const colleague = open && lookups.data?.users.find((u) => u.roleName === open.responsibleRole && u.id !== open.assigneeUserId && u.id !== me?.id)
    slots.push(
      pick([canFinish && free && open && `Dokonči ${STEP_ACC[open.step]}`, s?.startDate && can(P.seriesEdit) && 'Posuň zahájení o týden'], round),
      pick([s ? `Co u série ${s.code} ještě zbývá?` : 'Co u této série ještě zbývá?', open && `Kdo má ${STEP_ACC[open.step]}?`], round),
      colleague && open && can(P.seriesAssign) ? `${STEP_NOM[open.step]} převezme ${colleague.displayName}` : null,
      pick([canFinish && open && `Ukaž mi, jak dokončit ${STEP_ACC[open.step]}`, s?.startDate && 'Ukaž mi, jak změnit datum zahájení'], round),
    )
  } else if (area === 'dashboard') {
    const active = (machines.data ?? []).filter((c) => c.treatedPatients > 0)
    const byLoad = [...active].sort((a, b) => b.remainingPatients - a.remainingPatients)
    slots.push(
      pick(byLoad.map((c) => `Jak je na tom ${c.machine}?`), round),
      active.length > 0 ? 'Kolik je odzářeno a kolik zbývá?' : null,
      // Nothing runs on the day shown (a weekend, a holiday): point at the days that have data instead.
      machines.data && active.length === 0 ? 'Jak to vypadalo předchozí pracovní den?' : null,
      'Jak to vypadá další pracovní den?',
    )
  } else if (area === 'import') {
    slots.push(
      pendingCt > 0 ? 'Co čeká na potvrzení z CT?' : null,
      pendingCt > 0 && can(P.intakeConfirm) ? 'Potvrď bezpečné záznamy z CT' : null,
      pendingCt > 0 ? 'Ukaž mi, jak potvrdit záznam z CT' : null,
    )
  } else if (area === 'admin') {
    slots.push('Co je na této stránce?')
  } else {
    const items = mine.data?.items ?? []
    const kpis = mine.data?.kpis
    const myOpen = items.filter((i) => i.currentStep && DONE_PHRASE[i.currentStep] && i.currentAssigneeUserId === me?.id)
    const first = myOpen[0]
    // Another real patient for a date change, so two chips don't name the same person.
    const later = items.find((i) => i.id !== first?.id && i.startDate && (i.daysToStart ?? 0) > 0)
    const newFor = items.find((i) => i.id !== first?.id && i.id !== later?.id) ?? later
    // A batch: two or more of my open steps of one kind; „within three days“ when that is where they are.
    const sameStep = first?.currentStep ? myOpen.filter((i) => i.currentStep === first.currentStep) : []
    const soon = sameStep.filter((i) => i.daysToStart != null && i.daysToStart <= 3)
    const machine = lookups.data?.machines.filter((m) => m.isActive)

    slots.push(
      // Do something to one real patient.
      pick(
        [
          first?.currentStep && `${first.lastName} má ${DONE_PHRASE[first.currentStep]}`,
          later && can(P.seriesEdit) && `${later.lastName} začne ozařování o týden později`,
          newFor && can(P.seriesEdit) && `Založ novou sérii: ${newFor.lastName} ${newFor.firstName}, CT zítra`,
          pendingCt > 0 && can(P.intakeConfirm) && 'Potvrď bezpečné záznamy z CT',
        ],
        round,
      ),
      // Ask, or show a view.
      pick(
        [
          items.length > 0 && 'Co mám dnes na stole?',
          role === 'Physician' && kpis && kpis.contouringOverdue > 0 && 'Které konturace jsou po termínu?',
          role !== 'Physician' && kpis && kpis.waitingForPlanner > 0 && 'Které série čekají na plánování?',
          kpis && kpis.startingWithin3Days > 0 && 'Kdo začíná ozařování do tří dnů?',
          !!machine?.length && `Ukaž jen série na ${machine[round % machine.length].name}`,
          'Ukaž mi kanban',
          'Co mám v notifikacích?',
        ],
        round,
      ),
      // Many series at once.
      first?.currentStep && soon.length >= 2
        ? `Dokonči ${STEP_ACC[first.currentStep]} u všech, co začínají do tří dnů`
        : first?.currentStep && sameStep.length >= 2
          ? `Dokonči ${ALL_MINE[first.currentStep]}`
          : null,
      // Be walked through it.
      pick(['Ukaž mi, jak založit novou sérii', first?.currentStep && `Ukaž mi, jak dokončit ${STEP_ACC[first.currentStep]}`, 'Ukaž mi, jak změnit datum zahájení'], round),
    )
  }

  return slots.filter((s, i): s is string => !!s && slots.indexOf(s) === i).slice(0, MAX)
}
