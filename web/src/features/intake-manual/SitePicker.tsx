import { useMemo, useState, type ReactNode } from 'react'
import type { Schemas } from '../../app/api'
import { BODY_REGIONS, BodyMap, regionLabel, siteRegions, type BodyRegion } from '../../components/clinical/BodyMap'
import { Select } from '../../components/ui/Select'
import { FormField } from './FormField'

type Site = Schemas['LookupItemDto']

const isBreast = (r: BodyRegion | null) => r === 'prs-l' || r === 'prs-p'

/**
 * „Lokalita“ of a course: a body map next to the site list, both setting the same `siteId`.
 * A region on the map narrows the list to its sites (and picks the site when the region has only one);
 * a site picked from the list lights up its region. `children` are the other course fields, beside the map.
 * `otherSiteIds` (the series' other courses) show as dots on the map.
 */
export function SitePicker({
  sites,
  value,
  onChange,
  error,
  placeholder,
  otherSiteIds = [],
  children,
}: {
  sites: Site[] | undefined
  value: string | null
  onChange: (siteId: string | null) => void
  error?: string
  placeholder: string
  otherSiteIds?: (string | null)[]
  children?: ReactNode
}) {
  const [region, setRegion] = useState<BodyRegion | null>(null)
  const active = useMemo(() => (sites ?? []).filter((s) => s.isActive), [sites])
  const regionsOf = useMemo(() => new Map(active.map((s) => [String(s.id), siteRegions(s.name)])), [active])

  const counts = useMemo(() => {
    const c: Partial<Record<BodyRegion, number>> = {}
    for (const regions of regionsOf.values()) for (const r of regions) c[r] = (c[r] ?? 0) + 1
    return c
  }, [regionsOf])
  const available = BODY_REGIONS.filter((r) => counts[r])

  const siteRegionList = value ? (regionsOf.get(value) ?? []) : []
  const mapValue: BodyRegion[] = region ? [region] : siteRegionList
  const inRegion = (r: BodyRegion) => active.filter((s) => regionsOf.get(String(s.id))?.includes(r))
  const listed = region ? inRegion(region) : active
  const markers = [...new Set(otherSiteIds.flatMap((id) => (id ? (regionsOf.get(id) ?? []) : [])))].map((r) => ({ region: r }))

  const pickRegion = (next: BodyRegion[]) => {
    const added = next.filter((r) => !mapValue.includes(r))
    const removed = mapValue.filter((r) => !next.includes(r))
    // A site without a side (mamma) lights both breasts; a click on one of them picks that side.
    const r = added[0] ?? (mapValue.length > 1 && removed.length === 1 ? removed[0] : null)
    setRegion(r)
    if (!r) return onChange(null)
    const candidates = inRegion(r)
    if (value && candidates.some((s) => String(s.id) === value)) return
    onChange(candidates.length === 1 ? String(candidates[0].id) : null)
  }

  const description = isBreast(region)
    ? 'Číselník lokalit stranu prsu nerozlišuje, uveďte ji v poznámce ke kurzu.'
    : region
      ? `Jen lokality pro oblast ${regionLabel[region].toLocaleLowerCase('cs-CZ')}. Dalším kliknutím na mapu zobrazíte všechny.`
      : 'Vyberte na mapě těla, nebo ze seznamu.'

  return (
    <div className="grid gap-5 sm:grid-cols-[176px_1fr]">
      <div className="rounded-md border border-line bg-surface px-3 pt-3 pb-2.5">
        <BodyMap value={mapValue} onChange={pickRegion} available={available} counts={counts} markers={markers} label="Lokalita na mapě těla" />
        <p className="m-0 mt-1 text-center text-caption text-muted">Zepředu, strany z pohledu pacienta</p>
        {markers.length > 0 && (
          <p className="m-0 mt-1 flex items-center justify-center gap-1.5 text-caption text-muted">
            <span aria-hidden className="size-2 rounded-full bg-ink-2" />
            Ostatní kurzy
          </p>
        )}
      </div>
      <div className="grid content-start gap-4 sm:grid-cols-2">
        <FormField label="Lokalita" error={error} description={description} className="sm:col-span-2">
          <Select
            size="md"
            options={listed.map((s) => ({ value: String(s.id), label: s.name }))}
            placeholder={placeholder}
            value={value}
            onValueChange={(v) => {
              onChange(v)
              if (v && region && !regionsOf.get(v)?.includes(region)) setRegion(null)
            }}
            className="w-full"
          />
        </FormField>
        {children}
      </div>
    </div>
  )
}
