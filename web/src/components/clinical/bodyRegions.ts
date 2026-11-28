/** Front-view regions of the body map. Sides are the patient's: `prs-l` is drawn on the viewer's right. */
export const BODY_REGIONS = ['hlava', 'krk', 'hrudnik', 'prs-p', 'prs-l', 'bricho', 'panev', 'koncetiny'] as const

export type BodyRegion = (typeof BODY_REGIONS)[number]

export const regionLabel: Record<BodyRegion, string> = {
  hlava: 'Hlava',
  krk: 'Krk',
  hrudnik: 'Hrudník',
  'prs-p': 'Prs vpravo',
  'prs-l': 'Prs vlevo',
  bricho: 'Břicho',
  panev: 'Pánev',
  koncetiny: 'Končetiny',
}

const normalize = (s: string) => s.toLocaleLowerCase('cs-CZ').normalize('NFD').replace(/[̀-ͯ]/g, '')

/**
 * Regions a site from the „Lokalita“ lookup belongs to, read from its name (hlava - mozek, pánev - prostata, mamma+LU…).
 * The lookup doesn't record the breast side, so mamma maps to both breasts. CSI and „jiné“ have no region.
 */
export function siteRegions(siteName: string): BodyRegion[] {
  const n = normalize(siteName)
  if (n.startsWith('hlava')) return ['hlava']
  if (n.startsWith('head') || n.startsWith('krk')) return ['krk']
  if (n.startsWith('mamma') || n.startsWith('prs')) return ['prs-p', 'prs-l']
  if (n.startsWith('hrudnik') || n.startsWith('mantel') || n.startsWith('plic')) return ['hrudnik']
  if (n.startsWith('bricho') || n.startsWith('retroperitoneum')) return ['bricho']
  if (n.startsWith('panev')) return ['panev']
  if (n.startsWith('koncetin') || n.startsWith('ruka') || n.startsWith('noha')) return ['koncetiny']
  return []
}
