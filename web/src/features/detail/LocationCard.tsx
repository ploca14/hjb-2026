import { Toggle, ToggleGroup } from '@ui-sdk/react/toggle'
import { CircleCheck, MapPinOff } from 'lucide-react'
import type { Schemas } from '../../app/api'
import { BodyMap, siteRegions, type BodyRegion } from '../../components/clinical/BodyMap'
import { cn } from '../../lib/cn'
import { Card, CardHeader } from './Card'
import { ASSUMED_BREAST_SIDE } from './contours/fixture'

type Course = Schemas['CourseDto']

/** Where a course is on the body map; a breast is drawn on the left, as the contours are. */
export function courseRegion(c: Course): BodyRegion | null {
  const regions = c.siteName ? siteRegions(c.siteName) : []
  return regions.includes(ASSUMED_BREAST_SIDE) ? ASSUMED_BREAST_SIDE : (regions[0] ?? null)
}

const tile = cn(
  'flex w-full cursor-pointer flex-col items-start gap-0.5 rounded-[7px] border border-line bg-surface px-3 py-2 text-left outline-none',
  'transition-colors duration-150 ease-(--ease-out) hover:border-line-strong motion-reduce:transition-none',
  'data-pressed:border-brand data-pressed:bg-brand-bg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink',
)

/** Body map with a dot per course and a tile per course. Choosing either picks the course for the whole page. */
export function LocationCard({ courses, selected, onSelect }: { courses: Course[]; selected: number | null; onSelect: (courseId: number) => void }) {
  const current = courses.find((c) => c.id === selected) ?? null
  const currentRegion = current ? courseRegion(current) : null
  const mapped = courses.flatMap((c) => {
    const region = courseRegion(c)
    return region ? [{ course: c, region }] : []
  })
  const available = [...new Set(mapped.map((m) => m.region))]

  const pickRegion = (region: BodyRegion | undefined) => {
    const r = region ?? currentRegion
    if (!r) return
    const here = mapped.filter((m) => m.region === r).map((m) => m.course)
    const at = here.findIndex((c) => c.id === selected)
    const next = here[(at + 1) % here.length]
    if (next) onSelect(next.id)
  }

  return (
    <Card aria-labelledby="location-title">
      <CardHeader id="location-title" title="Lokalita kurzů" meta={current ? `vybrán ${current.code}` : undefined} />
      {courses.length === 0 ? (
        <p className="m-0 border-t border-line px-5 py-4 text-small text-muted">Série zatím nemá žádný kurz.</p>
      ) : (
        <>
          <div className="border-t border-line px-4 pt-3 pb-2">
            <BodyMap
              label="Lokalita kurzů na mapě těla"
              value={currentRegion ? [currentRegion] : []}
              onChange={(next) => pickRegion(next[0])}
              available={available}
              markers={[...new Map(mapped.map((m) => [m.region, { region: m.region, active: m.region === currentRegion }])).values()]}
            />
          </div>
          <ToggleGroup<string>
            aria-label="Kurzy série"
            orientation="vertical"
            value={selected !== null ? [String(selected)] : []}
            onValueChange={(next) => next[0] && onSelect(Number(next[0]))}
            className="flex flex-col gap-2 px-2 pb-2"
          >
            {courses.map((c) => {
              const region = courseRegion(c)
              const gear = [c.techniqueName, c.machineName].filter(Boolean).join(' · ')
              return (
                <Toggle key={c.id} value={String(c.id)} aria-label={`Kurz ${c.code}`} className={tile}>
                  <span className="flex w-full items-center gap-1.5 text-body font-semibold text-ink">
                    {c.code}
                    {c.id === selected && <CircleCheck aria-hidden size={14} className="ml-auto text-brand" />}
                  </span>
                  <span className="text-small text-ink-2">{c.siteName ?? 'Lokalita nezadána'}</span>
                  {!region && (
                    <span className="inline-flex items-center gap-1 text-caption text-muted">
                      <MapPinOff aria-hidden size={12} />
                      Lokalita mimo mapu
                    </span>
                  )}
                  <span className="text-caption text-muted">{gear || 'Technika a přístroj nezadány'}</span>
                </Toggle>
              )
            })}
          </ToggleGroup>
        </>
      )}
    </Card>
  )
}
