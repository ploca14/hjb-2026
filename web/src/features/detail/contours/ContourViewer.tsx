import { Toggle, ToggleGroup } from '@ui-sdk/react/toggle'
import { Minus, Plus, RotateCcw } from 'lucide-react'
import { useState } from 'react'
import { Button } from '../../../components/ui/Button'
import { cn } from '../../../lib/cn'
import type { AnatomyPart, ContourSet, Structure } from './fixture'

const ZOOM = [1, 1.5, 2, 3]
const SIZE = 400
const MID = SIZE / 2

const anatomyLook: Record<AnatomyPart['kind'], string> = {
  outline: 'fill-none stroke-line-strong',
  bone: 'fill-subtle stroke-line-strong',
  line: 'fill-none stroke-line-strong',
}

const zoomButton = 'size-8 rounded-[3px] px-0 text-ink-2 hover:text-ink'

/**
 * Schematic frontal view with the structure set drawn over it. Contours are a UI SDK toggle group, so a click, the
 * keyboard or the assistant select a structure the same way. Zoom scales the drawing around the selected structure.
 */
export function ContourViewer({
  set,
  visible,
  selected,
  hovered,
  onSelect,
  onHover,
}: {
  set: ContourSet
  visible: Set<string>
  selected: string | null
  hovered: string | null
  onSelect: (id: string) => void
  onHover: (id: string | null) => void
}) {
  const [level, setLevel] = useState(0)
  const zoom = ZOOM[level]
  const drawn = set.structures.filter((s): s is Structure & { d: string } => s.d !== null)
  // Larger structures first, so a smaller one lying on top of them stays clickable.
  const paintOrder = [...drawn].sort((a, b) => (b.volume ?? 0) - (a.volume ?? 0))
  const focus = drawn.find((s) => s.id === selected && visible.has(s.id))
  const [fx, fy] = zoom > 1 && focus ? focus.at : [MID, MID]
  const place = (x: number, y: number) => [MID + (x - fx) * zoom, MID + (y - fy) * zoom] as const
  const motion = 'transition-transform duration-200 ease-(--ease-out) motion-reduce:transition-none'

  return (
    <div className="relative">
      <span aria-hidden title="Pravá strana pacienta" className="absolute top-1/2 left-3 -translate-y-1/2 text-caption font-semibold text-muted">
        P
      </span>
      <span aria-hidden title="Levá strana pacienta" className="absolute top-1/2 right-3 -translate-y-1/2 text-caption font-semibold text-muted">
        L
      </span>
      <div role="group" aria-label="Přiblížení" className="absolute top-0 right-0 z-10 flex items-center gap-0.5 rounded-[7px] border border-line bg-surface p-[3px] shadow-card">
        <Button variant="ghost" size="sm" icon={Minus} aria-label="Oddálit" disabled={level === 0} className={zoomButton} onClick={() => setLevel((l) => Math.max(0, l - 1))} />
        <span className="w-10 text-center text-caption text-muted tabular-nums" aria-live="polite">
          {zoom.toLocaleString('cs-CZ')}×
        </span>
        <Button
          variant="ghost"
          size="sm"
          icon={Plus}
          aria-label="Přiblížit"
          disabled={level === ZOOM.length - 1}
          className={zoomButton}
          onClick={() => setLevel((l) => Math.min(ZOOM.length - 1, l + 1))}
        />
        <Button variant="ghost" size="sm" icon={RotateCcw} aria-label="Obnovit pohled" disabled={level === 0} className={zoomButton} onClick={() => setLevel(0)} />
      </div>

      <ToggleGroup<string>
        aria-label="Kontury na schématu"
        value={selected ? [selected] : []}
        onValueChange={(next) => next[0] && onSelect(next[0])}
        render={<svg viewBox={`0 0 ${SIZE} ${SIZE}`} />}
        className="mx-auto block aspect-square max-h-[min(440px,52dvh)] w-full overflow-hidden"
        onPointerLeave={() => onHover(null)}
      >
        <g className={motion} style={{ transform: `translate(${MID - fx * zoom}px, ${MID - fy * zoom}px) scale(${zoom})`, transformOrigin: '0 0' }}>
          <g aria-hidden>
            {set.anatomy.map((a, i) => (
              <path key={i} d={a.d} vectorEffect="non-scaling-stroke" strokeWidth={1} className={anatomyLook[a.kind]} />
            ))}
          </g>
          {paintOrder.map((s) => {
            const shown = visible.has(s.id)
            const active = s.id === selected
            const lit = active || s.id === hovered
            return (
              <Toggle
                key={s.id}
                value={s.id}
                aria-label={s.name}
                disabled={!shown}
                render={<g />}
                className={cn(
                  'cursor-pointer outline-none transition-opacity duration-150 ease-out motion-reduce:transition-none',
                  'focus-visible:[&>path]:[stroke-width:3.5]',
                  !shown && 'pointer-events-none opacity-0',
                )}
                onPointerEnter={() => onHover(s.id)}
              >
                <path
                  d={s.d}
                  fill={s.color}
                  fillOpacity={s.dashed ? (lit ? 0.12 : 0.04) : active ? 0.34 : lit ? 0.28 : 0.16}
                  stroke={s.color}
                  strokeWidth={active ? 3 : lit ? 2.25 : 1.5}
                  strokeDasharray={s.dashed ? '6 4' : undefined}
                  vectorEffect="non-scaling-stroke"
                  className="transition-[fill-opacity,stroke-width] duration-150 ease-out motion-reduce:transition-none"
                />
              </Toggle>
            )
          })}
        </g>
        <g aria-hidden className="pointer-events-none">
          {drawn.map((s) => {
            const [x, y] = place(...s.at)
            const active = s.id === selected
            const lit = active || s.id === hovered
            const w = s.name.length * (active ? 6.6 : 6) + 14
            return (
              <g
                key={s.id}
                className={cn(motion, 'transition-[transform,opacity]', !visible.has(s.id) && 'opacity-0')}
                style={{ transform: `translate(${x}px, ${y}px)` }}
              >
                <rect
                  x={-w / 2}
                  y={-10}
                  width={w}
                  height={20}
                  rx={6}
                  className="fill-surface"
                  stroke={lit ? s.color : 'var(--color-line-strong)'}
                  strokeWidth={lit ? 1.5 : 1}
                />
                <text textAnchor="middle" dy="0.35em" className={cn('text-[11px]', active ? 'fill-ink font-semibold' : 'fill-ink-2')}>
                  {s.name}
                </text>
              </g>
            )
          })}
        </g>
      </ToggleGroup>
    </div>
  )
}
