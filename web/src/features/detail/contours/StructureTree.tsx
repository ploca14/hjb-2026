import { Tree, TreeGroup, TreeItem, TreeItemCheckbox, TreeItemIndicator, TreeItemLabel, type TreeItemData } from '@ui-sdk/react/tree'
import { ChevronRight, CircleHelp, Eye, EyeOff } from 'lucide-react'
import { useMemo, useState } from 'react'
import { SearchField } from '../../../components/ui/SearchField'
import { cn } from '../../../lib/cn'
import type { Structure } from './fixture'

const GROUPS = [
  { value: 'targets', label: 'Cílové objemy', kind: 'target' },
  { value: 'oars', label: 'Rizikové orgány (OAR)', kind: 'oar' },
] as const

const normalize = (s: string) => s.toLocaleLowerCase('cs-CZ').normalize('NFD').replace(/[̀-ͯ]/g, '')

const rowClass = cn(
  'flex min-h-9 min-w-0 cursor-pointer items-center gap-2 rounded-sm py-1.5 pr-1.5 text-body text-ink select-none',
  'pl-[calc((var(--tree-level)-1)*1.25rem+0.25rem)]',
  'transition-colors duration-150 ease-(--ease-out) hover:bg-subtle data-[hovered]:bg-subtle motion-reduce:transition-none',
  'data-selected:bg-brand-bg data-selected:font-semibold data-selected:hover:bg-brand-bg',
  '[[data-slot=tree-item]:focus-visible>&]:outline-2 [[data-slot=tree-item]:focus-visible>&]:-outline-offset-2 [[data-slot=tree-item]:focus-visible>&]:outline-ink',
)

const eyeClass = cn(
  'ml-auto inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-sm text-muted transition-colors duration-150 hover:bg-surface hover:text-ink',
  '[&>.eye-off]:hidden data-unchecked:[&>.eye]:hidden data-unchecked:[&>.eye-off]:block data-indeterminate:[&>.eye]:opacity-50',
)

function Swatch({ s }: { s: Structure }) {
  return (
    <span
      aria-hidden
      className={cn('size-3 shrink-0 rounded-xs', s.d === null ? 'border-[1.5px] border-dotted' : s.dashed && 'border-[1.5px] border-dashed')}
      style={{
        borderColor: s.d === null || s.dashed ? s.color : undefined,
        backgroundColor: s.d === null ? undefined : s.dashed ? `${s.color}33` : s.color,
      }}
    />
  )
}

/**
 * Structures in two groups, as a UI SDK tree: arrows move, Enter selects, Space shows or hides (the item's checkbox,
 * drawn as an eye). A search keeps the matches and their group.
 */
export function StructureTree({
  structures,
  visible,
  onVisibleChange,
  selected,
  onSelect,
  hovered,
  onHover,
}: {
  structures: Structure[]
  visible: Set<string>
  onVisibleChange: (next: Set<string>) => void
  selected: string | null
  onSelect: (id: string) => void
  hovered: string | null
  onHover: (id: string | null) => void
}) {
  const [query, setQuery] = useState('')
  const byId = useMemo(() => new Map(structures.map((s) => [s.id, s])), [structures])

  const items = useMemo<TreeItemData[]>(() => {
    const q = normalize(query.trim())
    return GROUPS.map((g) => ({
      value: g.value,
      label: g.label,
      children: structures.filter((s) => s.kind === g.kind && (!q || normalize(s.name).includes(q))).map((s) => ({ value: s.id, label: s.name })),
    })).filter((g) => g.children.length > 0)
  }, [structures, query])

  const shownLeaves = items.flatMap((g) => g.children ?? []).map((c) => c.value)

  return (
    <div className="flex min-h-0 flex-col gap-3">
      <SearchField label="Hledat strukturu" placeholder="Hledat strukturu…" value={query} onValueChange={setQuery} />
      {items.length === 0 ? (
        <p className="m-0 px-1 py-4 text-small text-muted">Žádná struktura neodpovídá „{query}“.</p>
      ) : (
        <Tree
          aria-label="Struktury"
          items={items}
          value={selected}
          defaultExpanded={GROUPS.map((g) => g.value)}
          expandOnPress={false}
          checkable
          checkStrategy="leaf"
          checked={shownLeaves.filter((id) => visible.has(id))}
          onCheckedChange={(next) => {
            const out = new Set([...visible].filter((id) => !shownLeaves.includes(id)))
            for (const id of next) out.add(id)
            onVisibleChange(out)
          }}
          onValueChange={(v, details) => {
            if (!v || !byId.has(v)) return details.cancel()
            onSelect(v)
          }}
          onPointerLeave={() => onHover(null)}
        >
          {items.map((g) => (
            <TreeItem key={g.value} value={g.value} className="outline-none">
              <TreeItemLabel className={cn(rowClass, 'font-medium data-selected:bg-transparent')}>
                <TreeItemIndicator className="inline-flex size-4 shrink-0 items-center justify-center text-muted transition-transform duration-150 ease-(--ease-out) data-expanded:rotate-90 motion-reduce:transition-none">
                  <ChevronRight aria-hidden size={14} />
                </TreeItemIndicator>
                <span className="min-w-0 truncate">{g.label}</span>
                <span className="text-small font-normal text-muted tabular-nums">{g.children?.length}</span>
                <TreeItemCheckbox className={eyeClass}>
                  <Eye aria-hidden size={16} className="eye" />
                  <EyeOff aria-hidden size={16} className="eye-off" />
                </TreeItemCheckbox>
              </TreeItemLabel>
              <TreeGroup>
                {g.children?.map((c) => {
                  const s = byId.get(c.value)!
                  const shown = visible.has(s.id)
                  return (
                    <TreeItem key={s.id} value={s.id} label={s.name} className="outline-none">
                      <TreeItemLabel
                        className={rowClass}
                        data-hovered={hovered === s.id ? '' : undefined}
                        onPointerEnter={() => onHover(s.id)}
                      >
                        <Swatch s={s} />
                        <span className={cn('flex min-w-0 flex-col', !shown && 'text-muted')}>
                          <span className="truncate">{s.name}</span>
                          {s.d === null && (
                            <span className="inline-flex items-center gap-1 text-caption font-normal text-muted">
                              <CircleHelp aria-hidden size={12} />
                              Kontura nezadána
                            </span>
                          )}
                        </span>
                        <TreeItemCheckbox className={eyeClass}>
                          <Eye aria-hidden size={16} className="eye" />
                          <EyeOff aria-hidden size={16} className="eye-off" />
                        </TreeItemCheckbox>
                      </TreeItemLabel>
                    </TreeItem>
                  )
                })}
              </TreeGroup>
            </TreeItem>
          ))}
        </Tree>
      )}
    </div>
  )
}
