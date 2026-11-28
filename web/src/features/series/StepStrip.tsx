import type { Schemas } from '../../app/api'
import { formatDate } from '../../ui/format'
import { STRIP_CODES } from './steps'

const statusLabel: Record<Schemas['StepStatus'], string> = {
  Done: 'hotovo',
  Open: 'aktuální',
  Pending: 'čeká',
  NotApplicable: 'neuplatní se',
}

export function StepCell({ s }: { s: Schemas['StepSummaryDto'] }) {
  const cls = s.isLate
    ? 'border-warn bg-warn-bg text-warn'
    : s.status === 'Done'
      ? 'border-ok bg-ok text-white'
      : s.status === 'Open'
        ? 'border-action bg-action/10 text-action-dark ring-1 ring-action'
        : s.status === 'NotApplicable'
          ? 'border-dashed border-line bg-white text-line'
          : 'border-line bg-white text-muted'
  const title = `${s.shortCode}: ${s.isLate ? 'po termínu' : statusLabel[s.status]}${s.dueDate ? `, termín ${formatDate(s.dueDate)}` : ''}${s.assigneeName ? `, ${s.assigneeName}` : ''}`
  return (
    <span title={title} aria-label={title} className={`inline-flex h-6 w-6 items-center justify-center rounded border text-xs font-bold ${cls}`}>
      {s.status === 'NotApplicable' ? '–' : s.shortCode}
    </span>
  )
}

export function StepStrip({ steps }: { steps: Schemas['StepSummaryDto'][] }) {
  return (
    <div className="flex gap-1">
      {STRIP_CODES.map((code) => {
        const s = steps.find((x) => x.shortCode === code)
        return s ? <StepCell key={code} s={s} /> : null
      })}
    </div>
  )
}

export function StepLegend() {
  return (
    <div className="flex flex-wrap items-center gap-3 text-xs text-muted">
      <span className="flex items-center gap-1"><span className="h-3 w-3 rounded border border-ok bg-ok" /> hotovo</span>
      <span className="flex items-center gap-1"><span className="h-3 w-3 rounded border border-action bg-action/10 ring-1 ring-action" /> aktuální</span>
      <span className="flex items-center gap-1"><span className="h-3 w-3 rounded border border-warn bg-warn-bg" /> po termínu</span>
      <span className="flex items-center gap-1"><span className="h-3 w-3 rounded border border-line bg-white" /> čeká</span>
      <span className="flex items-center gap-1"><span className="h-3 w-3 rounded border border-dashed border-line bg-white" /> neuplatní se</span>
      <span>S stažení · K konturace · P plánování · O ověření · V zadání do R&amp;V</span>
    </div>
  )
}
