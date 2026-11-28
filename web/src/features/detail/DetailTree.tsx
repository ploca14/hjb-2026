import { useQuery } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { Tree, TreeGroup, TreeItem, TreeItemIndicator, TreeItemLabel, type TreeItemData } from '@ui-sdk/react/tree'
import { ArrowUpRight, ChevronRight, Circle, CircleAlert, CircleCheck, CircleDot, CircleMinus, FileText, Layers, User, type LucideIcon } from 'lucide-react'
import { useReducedMotion } from 'motion/react'
import { useMemo, useState } from 'react'
import { api, unwrap, type Schemas } from '../../app/api'
import { stepState, stepStateLabel, type StepState } from '../../components/detail/stepState'
import { cn } from '../../lib/cn'
import type { SeriesDetail, SeriesListItem } from '../series/queries'
import { STEP_LABELS } from '../series/steps'

type Step = Schemas['StepDto']
type Course = Schemas['CourseDto']
type SeriesRef = Pick<SeriesListItem, 'id' | 'number' | 'code' | 'isArchived' | 'currentStep'>

type Node = TreeItemData & {
  children?: Node[]
  icon: LucideIcon
  iconClass?: string
  meta?: string
  /** Id of the element on the page the node reveals. */
  target?: string
  /** Another series of the patient, which the node opens. */
  seriesId?: number
  stepState?: StepState
}

export const sectionId = {
  patient: 'detail-patient',
  steps: 'detail-steps',
  course: (id: number) => `course-${id}`,
  step: (id: number) => `step-${id}`,
}

const stepIcon: Record<StepState, [LucideIcon, string]> = {
  done: [CircleCheck, 'text-ok'],
  current: [CircleDot, 'text-brand'],
  late: [CircleAlert, 'text-warn'],
  pending: [Circle, 'text-muted'],
  na: [CircleMinus, 'text-muted'],
}

/** The patient's series, archived ones too. The list search matches the RČ. */
function usePatientSeries(birthNumber: string) {
  const fetchList = (filter: 'All' | 'Archived') =>
    unwrap(api.GET('/api/series', { params: { query: { filter, search: birthNumber, page: 1, pageSize: 50 } } }))
  const active = useQuery({ queryKey: ['series', 'patient', birthNumber, 'All'], queryFn: () => fetchList('All'), staleTime: 30_000 })
  const archived = useQuery({ queryKey: ['series', 'patient', birthNumber, 'Archived'], queryFn: () => fetchList('Archived'), staleTime: 30_000 })
  return useMemo(() => {
    const rows = [...(active.data?.items ?? []), ...(archived.data?.items ?? [])]
    return [...new Map(rows.filter((r) => r.birthNumber === birthNumber).map((r) => [r.id, r])).values()]
  }, [active.data, archived.data, birthNumber])
}

const stepNode = (st: Step): Node => {
  const state = stepState(st)
  const [icon, iconClass] = stepIcon[state]
  return { value: `step-${st.id}`, label: st.displayName, icon, iconClass, target: sectionId.step(st.id), stepState: state }
}

const courseNode = (c: Course, steps: Step[]): Node => ({
  value: `course-${c.id}`,
  label: `Kurz ${c.code}`,
  meta: c.siteName ?? undefined,
  icon: Layers,
  iconClass: 'text-muted',
  target: sectionId.course(c.id),
  children: steps.length ? steps.map(stepNode) : undefined,
})

/** Steps in workflow order; courses sit where their own steps (Ověření per course) come in the workflow. */
function seriesChildren(s: SeriesDetail): Node[] {
  const seriesSteps = s.steps.filter((st) => st.courseId == null)
  const courseSteps = s.steps.filter((st) => st.courseId != null)
  const courses = s.courses.map((c) => courseNode(c, courseSteps.filter((st) => st.courseId === c.id)))
  const at = courseSteps.length ? Math.min(...courseSteps.map((st) => st.order)) : -Infinity
  return [
    ...seriesSteps.filter((st) => st.order < at).map(stepNode),
    ...courses,
    ...seriesSteps.filter((st) => st.order >= at).map(stepNode),
  ]
}

const seriesMeta = (r: SeriesRef) => (r.isArchived ? 'archiv' : r.currentStep ? STEP_LABELS[r.currentStep] : 'hotovo')

function buildTree(s: SeriesDetail, others: SeriesRef[]): Node[] {
  const list = others.some((o) => o.id === s.id) ? others : [...others, s]
  const series = [...list]
    .sort((a, b) => a.number - b.number)
    .map(
      (o): Node =>
        o.id === s.id
          ? { value: `series-${s.id}`, label: `Série ${s.code}`, meta: seriesMeta(s), icon: FileText, target: sectionId.patient, children: seriesChildren(s) }
          : { value: `series-${o.id}`, label: `Série ${o.code}`, meta: seriesMeta(o), icon: FileText, seriesId: o.id },
    )
  return [
    {
      value: 'patient',
      label: `${s.patient.lastName.toLocaleUpperCase('cs-CZ')} ${s.patient.firstName}`,
      icon: User,
      target: sectionId.patient,
      children: series,
    },
  ]
}

function index(nodes: Node[], map = new Map<string, Node>()) {
  for (const n of nodes) {
    map.set(n.value, n)
    if (n.children) index(n.children, map)
  }
  return map
}

const rowClass = cn(
  'flex h-8 min-w-0 cursor-pointer items-center gap-1.5 rounded-sm pr-2 text-small text-ink-2 select-none',
  'pl-[calc((var(--tree-level)-1)*0.875rem+0.25rem)]',
  'transition-colors duration-150 ease-(--ease-out) hover:bg-subtle motion-reduce:transition-none',
  'data-current:font-semibold data-current:text-ink',
  'data-selected:bg-brand-bg data-selected:text-ink data-selected:hover:bg-brand-bg',
  '[[data-slot=tree-item]:focus-visible>&]:outline-2 [[data-slot=tree-item]:focus-visible>&]:-outline-offset-2 [[data-slot=tree-item]:focus-visible>&]:outline-ink',
)

function Items({ nodes }: { nodes: Node[] }) {
  return nodes.map((n) => {
    const Icon = n.icon
    return (
      <TreeItem key={n.value} value={n.value} className="outline-none">
        <TreeItemLabel className={rowClass}>
          {n.children ? (
            <TreeItemIndicator className="inline-flex size-4 shrink-0 cursor-pointer items-center justify-center rounded-xs text-muted transition-transform duration-150 ease-(--ease-out) hover:text-ink data-expanded:rotate-90 motion-reduce:transition-none">
              <ChevronRight aria-hidden size={14} />
            </TreeItemIndicator>
          ) : (
            <span aria-hidden className="size-4 shrink-0" />
          )}
          <Icon aria-hidden size={15} strokeWidth={1.75} className={cn('shrink-0', n.iconClass)} />
          <span className={cn('min-w-0 flex-1 truncate', n.stepState === 'na' && 'text-muted', n.stepState === 'late' && 'font-semibold')}>
            {n.label}
            {n.stepState && <span className="sr-only">: {stepStateLabel[n.stepState]}</span>}
          </span>
          {n.meta && <span className="max-w-[45%] shrink-0 truncate text-caption font-normal text-muted">{n.meta}</span>}
          {n.seriesId && <ArrowUpRight aria-hidden size={13} className="shrink-0 text-muted" />}
        </TreeItemLabel>
        {n.children && (
          <TreeGroup>
            <Items nodes={n.children} />
          </TreeGroup>
        )}
      </TreeItem>
    )
  })
}

/** Patient → series → courses → steps. Choosing a node reveals its section on the page; another series opens. */
export function DetailTree({ s, className }: { s: SeriesDetail; className?: string }) {
  const navigate = useNavigate()
  const reduce = useReducedMotion()
  const others = usePatientSeries(s.patient.birthNumber)
  const nodes = useMemo(() => buildTree(s, others), [s, others])
  const byValue = useMemo(() => index(nodes), [nodes])
  const [value, setValue] = useState<string | null>(`series-${s.id}`)

  const reveal = (n: Node) => {
    const el = n.target ? document.getElementById(n.target) : null
    if (!el) return
    el.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: n.stepState ? 'center' : 'start' })
    if (!reduce && n.target !== sectionId.patient)
      el.animate([{ boxShadow: 'inset 0 0 0 2px var(--color-brand)' }, { boxShadow: 'inset 0 0 0 2px transparent' }], {
        duration: 1400,
        easing: 'ease-out',
      })
  }

  return (
    <nav aria-label="Pacient a série" className={cn('rounded-lg border border-line bg-surface p-2 shadow-card', className)}>
      <p className="m-0 px-2 pt-1.5 pb-1 text-label font-semibold text-muted uppercase">Pacient a série</p>
      <Tree
        key={s.id}
        aria-label="Pacient, série, kurzy a kroky"
        items={nodes}
        current={`series-${s.id}`}
        value={value}
        expandOnPress={false}
        defaultExpanded={['patient', `series-${s.id}`, ...s.courses.map((c) => `course-${c.id}`)]}
        onValueChange={(v, details) => {
          const n = v ? byValue.get(v) : undefined
          if (!n) return
          if (n.seriesId) {
            details.cancel()
            void navigate({ to: '/series/$id', params: { id: String(n.seriesId) } })
            return
          }
          setValue(v)
        }}
        onAction={(v) => {
          const n = byValue.get(v)
          if (n && !n.seriesId) reveal(n)
        }}
      >
        <Items nodes={nodes} />
      </Tree>
    </nav>
  )
}
