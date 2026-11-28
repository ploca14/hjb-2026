import { Toggle, ToggleGroup } from '@ui-sdk/react/toggle'
import { Crosshair } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { cn } from '../../lib/cn'
import { BODY_REGIONS, regionLabel, type BodyRegion } from './bodyRegions'

export { BODY_REGIONS, regionLabel, siteRegions, type BodyRegion } from './bodyRegions'

// Front view, 140 × 280. Paint order is also keyboard order; limbs come first so they sit behind the torso.
const shapes: Record<BodyRegion, ReactNode> = {
  koncetiny: (
    <>
      <path d="M34 57 Q26 59 25 71 L20 138 Q20 144 25 144 L28 144 Q32 144 32 140 L36 80 Z" />
      <path d="M106 57 Q114 59 115 71 L120 138 Q120 144 115 144 L112 144 Q108 144 108 140 L104 80 Z" />
      <path d="M40 163 Q50 170 68 172 L66 262 Q66 268 60 268 L53 268 Q47 268 47 262 Z" />
      <path d="M100 163 Q90 170 72 172 L74 262 Q74 268 80 268 L87 268 Q93 268 93 262 Z" />
    </>
  ),
  krk: <path d="M63 39.5 H77 V51 H63 Z" />,
  hlava: <ellipse cx="70" cy="23" rx="14" ry="17" />,
  hrudnik: <path d="M36 59 Q37 51 48 50 H92 Q103 51 104 59 V104 H36 Z" />,
  'prs-p': <circle cx="56" cy="80" r="9" />,
  'prs-l': <circle cx="84" cy="80" r="9" />,
  bricho: <path d="M36 104 H104 V140 H36 Z" />,
  panev: <path d="M36 140 H104 V152 Q104 168 70 170 Q36 168 36 152 Z" />,
}

const markerAt: Record<BodyRegion, [number, number]> = {
  hlava: [70, 22],
  krk: [70, 45],
  hrudnik: [70, 66],
  'prs-p': [56, 80],
  'prs-l': [84, 80],
  bricho: [70, 122],
  panev: [70, 156],
  koncetiny: [29, 110],
}

const paintOrder: BodyRegion[] = ['koncetiny', 'hlava', 'krk', 'hrudnik', 'prs-p', 'prs-l', 'bricho', 'panev']

const shapeBase = 'stroke-line-strong [stroke-width:1]'
const fills: Record<BodyRegion, string> = {
  koncetiny: 'fill-subtle',
  krk: 'fill-surface',
  hlava: 'fill-surface',
  hrudnik: 'fill-surface',
  'prs-p': 'fill-surface',
  'prs-l': 'fill-surface',
  bricho: 'fill-surface',
  panev: 'fill-surface',
}

const interactive = cn(
  'cursor-pointer outline-none',
  '[&>*]:transition-[fill,stroke] [&>*]:duration-150 [&>*]:ease-out motion-reduce:[&>*]:transition-none',
  'hover:[&>*]:fill-brand-bg hover:[&>*]:stroke-brand',
  'data-pressed:[&>*]:fill-brand data-pressed:[&>*]:stroke-brand',
  'focus-visible:[&>*]:stroke-ink focus-visible:[&>*]:[stroke-width:2.5]',
)

export type BodyMapProps = {
  /** Selected regions. One at most unless `multiple`. */
  value: BodyRegion[]
  onChange: (value: BodyRegion[]) => void
  multiple?: boolean
  /** Regions you can pick; the rest are drawn but inert. All by default. */
  available?: readonly BodyRegion[]
  /** A number per region (sites, series…), shown in its name and the caption. */
  counts?: Partial<Record<BodyRegion, number>>
  /** Dots on regions, like one per treatment course; `active` draws the chosen one. */
  markers?: { region: BodyRegion; active?: boolean }[]
  /** Accessible name of the map. */
  label?: string
  className?: string
}

/**
 * Body silhouette (front view) with selectable regions, for picking a treatment site or filtering by it.
 * A UI SDK toggle group: Tab reaches the map, arrow keys move between regions, Enter or Space selects.
 */
export function BodyMap({
  value,
  onChange,
  multiple = false,
  available = BODY_REGIONS,
  counts,
  markers,
  label = 'Oblast těla',
  className,
}: BodyMapProps) {
  const [pointed, setPointed] = useState<BodyRegion | null>(null)
  const name = (r: BodyRegion) => (counts?.[r] != null ? `${regionLabel[r]} (${counts[r]})` : regionLabel[r])
  const selected = BODY_REGIONS.filter((r) => value.includes(r))
  const caption = pointed ? name(pointed) : selected.length ? selected.map(name).join(', ') : 'Bez výběru'

  return (
    <div className={cn('flex flex-col items-center gap-2', className)}>
      <div className="relative w-full">
        <span aria-hidden className="absolute top-0 left-1 text-caption font-medium text-muted" title="Pravá strana pacienta">
          P
        </span>
        <span aria-hidden className="absolute top-0 right-1 text-caption font-medium text-muted" title="Levá strana pacienta">
          L
        </span>
        <ToggleGroup<BodyRegion>
          aria-label={label}
          multiple={multiple}
          value={value}
          onValueChange={(next) => onChange(next)}
          orientation="vertical"
          render={<svg viewBox="0 0 140 280" />}
          className="mx-auto block h-auto w-full max-w-[124px] overflow-visible"
          onPointerLeave={() => setPointed(null)}
        >
          {paintOrder.map((r) =>
            available.includes(r) ? (
              <Toggle
                key={r}
                value={r}
                aria-label={name(r)}
                render={<g />}
                className={interactive}
                onPointerEnter={() => setPointed(r)}
                onFocus={() => setPointed(r)}
                onBlur={() => setPointed(null)}
              >
                <g className={cn(shapeBase, fills[r])}>{shapes[r]}</g>
              </Toggle>
            ) : (
              <g key={r} aria-hidden className={cn(shapeBase, fills[r], 'opacity-70')}>
                {shapes[r]}
              </g>
            ),
          )}
          {markers && markers.length > 0 && (
            <g aria-hidden className="pointer-events-none">
              {markers.map((m) => (
                <circle
                  key={`${m.region}-${m.active ? 'a' : 'i'}`}
                  cx={markerAt[m.region][0]}
                  cy={markerAt[m.region][1]}
                  r={m.active ? 5 : 4}
                  className={m.active ? 'fill-surface stroke-brand [stroke-width:2.5]' : 'fill-ink-2 stroke-surface [stroke-width:1.5]'}
                />
              ))}
            </g>
          )}
        </ToggleGroup>
      </div>
      <p aria-hidden className={cn('m-0 flex items-center gap-1.5 text-small', pointed || selected.length ? 'text-ink' : 'text-muted')}>
        <Crosshair size={14} className={pointed || selected.length ? 'text-brand' : 'text-muted'} />
        {caption}
      </p>
    </div>
  )
}
