import type { Schemas } from '../../../app/api'
import { siteRegions } from '../../../components/clinical/bodyRegions'

/*
 * Invented demo data. The API has no structure sets, volumes, doses or contours, so every value here is made up,
 * deterministic per course id, and only roughly clinically plausible. Drawings are schematic, frontal, in a
 * 400 × 400 box; the patient's right side is on the viewer's left.
 */

type Course = Schemas['CourseDto']

export type StructureKind = 'target' | 'oar'

export type Structure = {
  id: string
  name: string
  kind: StructureKind
  /** Colour from the (pretend) TPS. */
  color: string
  /** SVG path of the contour; null when nobody has contoured it yet. */
  d: string | null
  dashed?: boolean
  /** Where its label sits, and the point a zoom centres on. */
  at: [number, number]
  /** cm³; null without a contour. */
  volume: number | null
  dose?: { gy: number; fx: number }
  /** Dose limit of an organ at risk, as written in the plan. */
  constraint?: string
  contouredBy: string | null
  modified: string | null
  hiddenByDefault?: boolean
}

export type AnatomyPart = { d: string; kind: 'outline' | 'bone' | 'line' }

export type ContourSet = {
  regionLabel: string
  anatomy: AnatomyPart[]
  structures: Structure[]
  rtstructDate: string
  /** A breast course: the side isn't in the data, so it's drawn on ASSUMED_BREAST_SIDE and the UI says so. */
  breastSideAssumed: boolean
}

const circle = (cx: number, cy: number, r: number) => ellipse(cx, cy, r, r)
const ellipse = (cx: number, cy: number, rx: number, ry: number) =>
  `M${cx - rx} ${cy} a${rx} ${ry} 0 1 0 ${2 * rx} 0 a${rx} ${ry} 0 1 0 ${-2 * rx} 0 Z`
const bar = (x: number, y: number, w: number, h: number) => {
  const r = Math.min(w, h) / 2
  return `M${x + r} ${y} h${w - 2 * r} a${r} ${r} 0 0 1 ${r} ${r} v${h - 2 * r} a${r} ${r} 0 0 1 ${-r} ${r} h${-(w - 2 * r)} a${r} ${r} 0 0 1 ${-r} ${-r} v${-(h - 2 * r)} a${r} ${r} 0 0 1 ${r} ${-r} Z`
}

function seeded(seed: number) {
  let a = seed * 2654435761
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const addDays = (iso: string, days: number) => {
  const d = new Date(`${iso.slice(0, 10)}T12:00:00`)
  d.setDate(d.getDate() + days)
  return d.toISOString().slice(0, 10)
}

const normalize = (s: string) => s.toLocaleLowerCase('cs-CZ').normalize('NFD').replace(/[̀-ͯ]/g, '')

/* ---------- anatomy ---------- */

const torso: AnatomyPart[] = [
  { kind: 'outline', d: 'M112 28 L288 28 Q330 32 338 72 L352 368 Q352 384 336 384 L64 384 Q48 384 48 368 L62 72 Q70 32 112 28 Z' },
  { kind: 'bone', d: bar(190, 36, 20, 344) },
  { kind: 'line', d: 'M200 62 Q150 52 98 70' },
  { kind: 'line', d: 'M200 62 Q250 52 302 70' },
  { kind: 'line', d: 'M84 336 Q148 304 200 324 Q252 304 316 336' },
]

const pelvis: AnatomyPart[] = [
  { kind: 'outline', d: 'M72 28 H328 Q348 28 350 58 L358 360 Q358 384 336 384 H64 Q42 384 42 360 L50 58 Q52 28 72 28 Z' },
  { kind: 'bone', d: 'M82 76 Q60 160 108 228 Q138 250 160 240 Q150 172 180 122 Q140 80 82 76 Z' },
  { kind: 'bone', d: 'M318 76 Q340 160 292 228 Q262 250 240 240 Q250 172 220 122 Q260 80 318 76 Z' },
  { kind: 'bone', d: 'M182 108 Q200 98 218 108 L213 198 Q200 212 187 198 Z' },
  { kind: 'bone', d: 'M104 318 L90 384 H118 L130 322 Z' },
  { kind: 'bone', d: 'M296 318 L310 384 H282 L270 322 Z' },
  { kind: 'line', d: 'M158 336 Q200 352 242 336' },
]

const head: AnatomyPart[] = [
  { kind: 'outline', d: `${ellipse(200, 160, 112, 136)}` },
  { kind: 'outline', d: 'M146 286 L140 392 M254 286 L260 392' },
  { kind: 'line', d: 'M112 206 Q132 296 200 306 Q268 296 288 206' },
]

/* ---------- structure sets ---------- */

type Draft = Omit<Structure, 'contouredBy' | 'modified' | 'volume'> & { volume: number }

const C = {
  ctv: '#e03131',
  ptv: '#f76707',
  heart: '#c2255c',
  lad: '#9c36b5',
  lungL: '#1c7ed6',
  lungR: '#22b8cf',
  breast: '#2f9e44',
  cord: '#e8b100',
  esophagus: '#ae3ec9',
  rectum: '#8c5a2b',
  bladder: '#f59f00',
  femurR: '#74c0fc',
  femurL: '#4c6ef5',
  eyeR: '#15aabf',
  eyeL: '#0c8599',
  chiasm: '#e64980',
  stem: '#7950f2',
  parotidR: '#40c057',
  parotidL: '#82c91e',
  mandible: '#868e96',
  larynx: '#be4bdb',
  liver: '#a0522d',
  kidneyR: '#5c7cfa',
  kidneyL: '#748ffc',
}

const thoraxOars = (cordLimit: string): Draft[] => [
  {
    id: 'plice-p',
    name: 'Plíce P',
    kind: 'oar',
    color: C.lungR,
    d: 'M186 80 C150 70 122 96 114 150 C104 214 106 270 112 318 C140 330 170 318 186 300 Z',
    at: [142, 120],
    volume: 1720,
    constraint: 'V5 Gy < 10 %',
  },
  {
    id: 'plice-l',
    name: 'Plíce L',
    kind: 'oar',
    color: C.lungL,
    d: 'M214 80 C250 70 278 96 286 150 C296 214 294 270 288 318 C260 330 236 318 214 300 Z',
    at: [258, 120],
    volume: 1480,
    constraint: 'V20 Gy < 20 %',
  },
  { id: 'micha', name: 'Mícha', kind: 'oar', color: C.cord, d: bar(196, 40, 8, 336), at: [200, 360], volume: 26, constraint: cordLimit },
]

function mammaSet(rnd: () => number): { label: string; anatomy: AnatomyPart[]; drafts: Draft[] } {
  const hypo = rnd() < 0.5
  const ptvDose = hypo ? { gy: 40.05, fx: 15 } : { gy: 50, fx: 25 }
  return {
    label: 'prs vlevo',
    anatomy: torso,
    drafts: [
      ...thoraxOars('Dmax < 35 Gy').map((s) =>
        s.id === 'micha' ? { ...s, hiddenByDefault: true } : s.id === 'plice-l' ? { ...s, constraint: hypo ? 'V17 Gy < 15 %' : 'V20 Gy < 15 %' } : s,
      ),
      { id: 'srdce', name: 'Srdce', kind: 'oar', color: C.heart, d: ellipse(230, 262, 46, 40), at: [222, 232], volume: 610, constraint: 'Dmean < 4 Gy' },
      { id: 'lad', name: 'LAD (r. interventricularis ant.)', kind: 'oar', color: C.lad, d: null, at: [240, 262], volume: 0, constraint: 'Dmax < 20 Gy' },
      { id: 'prs-p', name: 'Prs P', kind: 'oar', color: C.breast, d: circle(120, 298, 38), at: [120, 352], volume: 520, constraint: 'Dmean < 2 Gy' },
      { id: 'ptv-prs-l', name: 'PTV prs L', kind: 'target', color: C.ptv, d: circle(282, 298, 47), dashed: true, at: [300, 356], volume: 690, dose: ptvDose },
      { id: 'ctv-prs-l', name: 'CTV prs L', kind: 'target', color: C.ctv, d: circle(282, 298, 36), at: [282, 298], volume: 430, dose: ptvDose },
    ],
  }
}

function thoraxSet(site: string): { label: string; anatomy: AnatomyPart[]; drafts: Draft[] } {
  const lung = site.includes('plic')
  const [cx, cy, rx, ry] = lung ? [252, 150, 20, 20] : [200, 176, 26, 30]
  const name = lung ? 'plíce L' : 'hrudník'
  const dose = { gy: 60, fx: 30 }
  return {
    label: lung ? 'plíce vlevo' : 'hrudník',
    anatomy: torso,
    drafts: [
      ...thoraxOars('Dmax < 50 Gy').map((s) => (s.id.startsWith('plice') ? { ...s, constraint: 'V20 Gy < 30 %' } : s)),
      { id: 'srdce', name: 'Srdce', kind: 'oar', color: C.heart, d: ellipse(230, 262, 46, 40), at: [222, 232], volume: 640, constraint: 'Dmean < 26 Gy' },
      { id: 'jicen', name: 'Jícen', kind: 'oar', color: C.esophagus, d: bar(203, 70, 9, 230), at: [207, 300], volume: 24, constraint: 'Dmean < 34 Gy' },
      { id: 'ptv', name: `PTV ${name}`, kind: 'target', color: C.ptv, d: ellipse(cx, cy, rx + 9, ry + 9), dashed: true, at: [cx + rx + 20, cy + ry + 14], volume: lung ? 118 : 196, dose },
      { id: 'ctv', name: `CTV ${name}`, kind: 'target', color: C.ctv, d: ellipse(cx, cy, rx, ry), at: [cx, cy], volume: lung ? 46 : 92, dose },
    ],
  }
}

function pelvisSet(site: string): { label: string; anatomy: AnatomyPart[]; drafts: Draft[] } {
  const prostate = site.includes('prostat')
  const oars: Draft[] = [
    { id: 'mm', name: 'Močový měchýř', kind: 'oar', color: C.bladder, d: ellipse(200, 228, 50, 36), at: [200, 206], volume: 210, constraint: 'V48 Gy < 25 %' },
    { id: 'rektum', name: 'Rektum', kind: 'oar', color: C.rectum, d: bar(186, 250, 28, 112), at: [200, 352], volume: 72, constraint: 'V57 Gy < 15 %' },
    { id: 'femur-p', name: 'Hlavice femuru P', kind: 'oar', color: C.femurR, d: circle(118, 300, 26), at: [118, 300], volume: 58, constraint: 'Dmax < 50 Gy' },
    { id: 'femur-l', name: 'Hlavice femuru L', kind: 'oar', color: C.femurL, d: circle(282, 300, 26), at: [282, 300], volume: 57, constraint: 'Dmax < 50 Gy' },
  ]
  if (prostate) {
    const dose = { gy: 60, fx: 20 }
    return {
      label: 'prostata',
      anatomy: pelvis,
      drafts: [
        ...oars,
        { id: 'ptv', name: 'PTV prostata', kind: 'target', color: C.ptv, d: circle(200, 296, 30), dashed: true, at: [244, 324], volume: 128, dose },
        { id: 'ctv', name: 'CTV prostata', kind: 'target', color: C.ctv, d: circle(200, 296, 20), at: [200, 296], volume: 48, dose },
      ],
    }
  }
  const dose = { gy: 45, fx: 25 }
  return {
    label: 'pánev',
    anatomy: pelvis,
    drafts: [
      { id: 'ptv', name: 'PTV pánev', kind: 'target', color: C.ptv, d: ellipse(200, 250, 84, 74), dashed: true, at: [292, 318], volume: 1340, dose },
      { id: 'ctv', name: 'CTV pánev', kind: 'target', color: C.ctv, d: ellipse(200, 250, 72, 62), at: [150, 196], volume: 960, dose },
      ...oars,
    ],
  }
}

function brainSet(): { label: string; anatomy: AnatomyPart[]; drafts: Draft[] } {
  const dose = { gy: 60, fx: 30 }
  return {
    label: 'mozek',
    anatomy: head,
    drafts: [
      { id: 'ptv', name: 'PTV mozek', kind: 'target', color: C.ptv, d: ellipse(246, 118, 40, 35), dashed: true, at: [290, 160], volume: 212, dose },
      { id: 'ctv', name: 'CTV mozek', kind: 'target', color: C.ctv, d: ellipse(246, 118, 30, 26), at: [246, 118], volume: 124, dose },
      { id: 'kmen', name: 'Mozkový kmen', kind: 'oar', color: C.stem, d: bar(188, 224, 24, 72), at: [200, 284], volume: 28, constraint: 'Dmax < 54 Gy' },
      { id: 'oko-p', name: 'Oko P', kind: 'oar', color: C.eyeR, d: circle(158, 198, 14), at: [158, 198], volume: 7.4, constraint: 'Dmax < 45 Gy' },
      { id: 'oko-l', name: 'Oko L', kind: 'oar', color: C.eyeL, d: circle(242, 198, 14), at: [242, 198], volume: 7.2, constraint: 'Dmax < 45 Gy' },
      { id: 'chiasma', name: 'Chiasma', kind: 'oar', color: C.chiasm, d: ellipse(200, 214, 14, 6), at: [200, 236], volume: 0.6, constraint: 'Dmax < 54 Gy' },
    ],
  }
}

function headNeckSet(): { label: string; anatomy: AnatomyPart[]; drafts: Draft[] } {
  const dose = { gy: 70, fx: 35 }
  return {
    label: 'hlava a krk',
    anatomy: head,
    drafts: [
      { id: 'ptv', name: 'PTV70', kind: 'target', color: C.ptv, d: ellipse(250, 300, 34, 48), dashed: true, at: [292, 344], volume: 118, dose },
      { id: 'ctv', name: 'CTV70', kind: 'target', color: C.ctv, d: ellipse(250, 300, 25, 38), at: [250, 300], volume: 64, dose },
      { id: 'parotis-p', name: 'Příušní žláza P', kind: 'oar', color: C.parotidR, d: ellipse(126, 248, 18, 28), at: [126, 248], volume: 26, constraint: 'Dmean < 26 Gy' },
      { id: 'parotis-l', name: 'Příušní žláza L', kind: 'oar', color: C.parotidL, d: ellipse(274, 236, 18, 28), at: [274, 222], volume: 25, constraint: 'Dmean < 26 Gy' },
      { id: 'mandibula', name: 'Dolní čelist', kind: 'oar', color: C.mandible, d: 'M118 220 Q134 300 200 310 Q266 300 282 220 L272 220 Q258 290 200 298 Q142 290 128 220 Z', at: [200, 304], volume: 68, constraint: 'Dmax < 70 Gy' },
      { id: 'hrtan', name: 'Hrtan', kind: 'oar', color: C.larynx, d: bar(188, 322, 24, 38), at: [200, 372], volume: 32, constraint: 'Dmean < 44 Gy' },
      { id: 'micha', name: 'Mícha', kind: 'oar', color: C.cord, d: bar(197, 230, 6, 160), at: [178, 250], volume: 18, constraint: 'Dmax < 45 Gy', hiddenByDefault: true },
    ],
  }
}

function genericSet(site: string): { label: string; anatomy: AnatomyPart[]; drafts: Draft[] } {
  const liver = site.includes('jatr')
  const [cx, cy] = liver ? [132, 154] : [222, 196]
  const name = liver ? 'játra' : 'oblast'
  const dose = liver ? { gy: 50, fx: 5 } : { gy: 45, fx: 25 }
  return {
    label: liver ? 'játra' : 'obecná oblast',
    anatomy: torso,
    drafts: [
      { id: 'jatra', name: 'Játra', kind: 'oar', color: C.liver, d: 'M84 118 Q150 96 214 116 Q206 180 152 202 Q98 206 86 162 Z', at: [112, 112], volume: 1520, constraint: 'Dmean < 15 Gy' },
      { id: 'ledvina-p', name: 'Ledvina P', kind: 'oar', color: C.kidneyR, d: ellipse(150, 256, 18, 32), at: [150, 296], volume: 152, constraint: 'Dmean < 15 Gy' },
      { id: 'ledvina-l', name: 'Ledvina L', kind: 'oar', color: C.kidneyL, d: ellipse(250, 252, 18, 32), at: [250, 292], volume: 148, constraint: 'Dmean < 15 Gy' },
      { id: 'micha', name: 'Mícha', kind: 'oar', color: C.cord, d: bar(196, 40, 8, 336), at: [200, 360], volume: 26, constraint: 'Dmax < 45 Gy' },
      { id: 'ptv', name: `PTV ${name}`, kind: 'target', color: C.ptv, d: circle(cx, cy, 34), dashed: true, at: [cx + 34, cy + 44], volume: liver ? 96 : 240, dose },
      { id: 'ctv', name: `CTV ${name}`, kind: 'target', color: C.ctv, d: circle(cx, cy, 25), at: [cx, cy], volume: liver ? 38 : 150, dose },
    ],
  }
}

function pick(siteName: string | null, rnd: () => number) {
  const site = normalize(siteName ?? '')
  const region = siteName ? siteRegions(siteName)[0] : undefined
  if (region === 'prs-p' || region === 'prs-l') return mammaSet(rnd)
  if (region === 'hrudnik') return thoraxSet(site)
  if (region === 'panev') return pelvisSet(site)
  if (region === 'hlava') return brainSet()
  if (region === 'krk') return headNeckSet()
  return genericSet(site)
}

/** The breast side isn't recorded anywhere, so a mamma course is drawn on the left. */
export const ASSUMED_BREAST_SIDE = 'prs-l' as const

export function contourSet(course: Course, ctx: { doctor: string | null; baseDate: string | null }): ContourSet {
  const rnd = seeded(course.id)
  const { label, anatomy, drafts } = pick(course.siteName, rnd)
  const rtstructDate = ctx.baseDate ?? addDays(new Date().toISOString(), -Math.floor(rnd() * 4) - 1)
  // Every fifth course still waits for its PTV, so the demo also shows approval blocked.
  const ptvMissing = course.id % 5 === 3
  const autoSegmented = rnd() < 0.6

  const structures = drafts.map((s): Structure => {
    const missing = s.d === null || (ptvMissing && s.kind === 'target' && s.dashed)
    const jitter = 0.88 + rnd() * 0.24
    const volume = s.volume < 2 ? Math.round(s.volume * jitter * 10) / 10 : Math.round(s.volume * jitter)
    const by = s.kind === 'oar' && autoSegmented ? `Autosegmentace TPS${ctx.doctor ? `, kontrola ${ctx.doctor}` : ''}` : ctx.doctor
    return {
      ...s,
      d: missing ? null : s.d,
      volume: missing ? null : volume,
      contouredBy: missing ? null : by,
      modified: missing ? null : addDays(rtstructDate, -Math.floor(rnd() * 2)),
    }
  })
  const region = course.siteName ? siteRegions(course.siteName)[0] : undefined
  return { regionLabel: label, anatomy, structures, rtstructDate, breastSideAssumed: region === 'prs-p' || region === 'prs-l' }
}
