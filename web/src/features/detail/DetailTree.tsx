import { useNavigate } from '@tanstack/react-router'
import { Tree, TreeGroup, TreeItem, TreeItemIndicator, TreeItemLabel, type TreeItemData } from '@ui-sdk/react/tree'
import { Archive, ChevronRight, FileText, Layers, User, type LucideIcon } from 'lucide-react'
import { useMemo } from 'react'
import { cn } from '../../lib/cn'
import type { SeriesDetail, SeriesListItem } from '../series/queries'
import { STEP_LABELS } from '../series/steps'
import { treeValue, usePatientSeries } from './shared'

type SeriesRef = Pick<SeriesListItem, 'id' | 'number' | 'code' | 'isArchived' | 'currentStep'>

type Node = TreeItemData & {
  children?: Node[]
  icon: LucideIcon
  meta?: string
  muted?: boolean
  /** Another series of the patient, which the node opens. */
  seriesId?: number
  courseId?: number
}

const seriesMeta = (r: SeriesRef) => (r.isArchived ? 'archiv' : r.currentStep ? STEP_LABELS[r.currentStep] : 'hotovo')

function buildTree(s: SeriesDetail, loaded: SeriesRef[]): Node[] {
  const list = loaded.some((o) => o.id === s.id) ? loaded : [...loaded, s]
  const series = [...list]
    .sort((a, b) => a.number - b.number)
    .map(
      (o): Node => ({
        value: treeValue.series(o.id),
        label: `Série ${o.code}`,
        meta: seriesMeta(o.id === s.id ? s : o),
        icon: o.isArchived ? Archive : FileText,
        muted: o.isArchived,
        seriesId: o.id === s.id ? undefined : o.id,
        children:
          o.id === s.id && s.courses.length > 0
            ? s.courses.map((c) => ({
                value: treeValue.course(c.id),
                label: `Kurz ${c.code}`,
                meta: c.siteName ?? 'lokalita nezadána',
                icon: Layers,
                muted: !c.isActive,
                courseId: c.id,
              }))
            : undefined,
      }),
    )
  return [{ value: 'patient', label: `${s.patient.lastName} ${s.patient.firstName}`, icon: User, children: series }]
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
        <TreeItemLabel className={cn(rowClass, n.muted && 'text-muted')}>
          {n.children ? (
            <TreeItemIndicator className="inline-flex size-4 shrink-0 cursor-pointer items-center justify-center rounded-xs text-muted transition-transform duration-150 ease-(--ease-out) hover:text-ink data-expanded:rotate-90 motion-reduce:transition-none">
              <ChevronRight aria-hidden size={14} />
            </TreeItemIndicator>
          ) : (
            <span aria-hidden className="size-4 shrink-0" />
          )}
          <Icon aria-hidden size={15} strokeWidth={1.75} className="shrink-0 text-muted" />
          <span className="min-w-0 flex-1 truncate">{n.label}</span>
          {n.meta && <span className="max-w-[50%] shrink-0 truncate text-caption font-normal text-muted">{n.meta}</span>}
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

/**
 * Patient → their series (archived ones muted) → the courses of this series. Another series opens it; a course opens
 * the Kurzy tab on that course. `value` is owned by the page, so the Kurzy tab follows it.
 */
export function DetailTree({
  s,
  value,
  onCourse,
  onSeries,
  className,
}: {
  s: SeriesDetail
  value: string
  onCourse: (courseId: number) => void
  /** This series' own node: back to the overview. */
  onSeries: () => void
  className?: string
}) {
  const navigate = useNavigate()
  const loaded = usePatientSeries(s.patient.id)
  const nodes = useMemo(() => buildTree(s, loaded), [s, loaded])
  const byValue = useMemo(() => index(nodes), [nodes])

  /** Only this series and its courses stay selected; another series is a link and the patient a heading. */
  const selectable = (n: Node | undefined) => !!n && (n.courseId !== undefined || n.value === treeValue.series(s.id))

  const act = (v: string) => {
    const n = byValue.get(v)
    if (!n) return
    if (n.seriesId) void navigate({ to: '/series/$id', params: { id: String(n.seriesId) }, search: (p: { od?: string }) => ({ od: p.od }) as never })
    else if (n.courseId) onCourse(n.courseId)
    else if (n.value === treeValue.series(s.id)) onSeries()
  }

  return (
    <nav aria-label="Pacient a série" className={cn('rounded-lg border border-line bg-surface p-2 shadow-card', className)}>
      <p className="m-0 px-2 pt-1.5 pb-1 text-label font-semibold text-muted uppercase">Pacient a série</p>
      <Tree
        key={s.id}
        aria-label="Pacient, série a kurzy"
        items={nodes}
        current={treeValue.series(s.id)}
        value={value}
        expandOnPress={false}
        defaultExpanded={['patient', treeValue.series(s.id)]}
        onValueChange={(v, details) => {
          if (!selectable(v ? byValue.get(v) : undefined)) details.cancel()
        }}
        onAction={act}
      >
        <Items nodes={nodes} />
      </Tree>
    </nav>
  )
}
