import { CalendarDays, MoreHorizontal } from 'lucide-react'
import type { Schemas } from '../../app/api'
import { cn } from '../../lib/cn'
import { formatDateShort, relativeDays } from '../../ui/format'
import { Avatar } from '../ui/Avatar'
import { Pill } from '../ui/Pill'
import { StepStrip } from '../ui/StepStrip'

type Series = Schemas['SeriesListItemDto']

const duePrefix: Partial<Record<Schemas['WorkflowStep'], string>> = {
  DataDownload: 'Stažení do',
  Contouring: 'Konturace do',
  Planning: 'Plán do',
  Verification: 'QA do',
  RecordAndVerify: 'R&V do',
  Start: 'Start',
}

const formatBirthNumber = (rc: string) => (rc.length > 6 ? `${rc.slice(0, 6)}/${rc.slice(6)}` : rc)
const unique = (values: (string | null | undefined)[]) => [...new Set(values.filter((v): v is string => !!v))].join(', ')
const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

function seriesIsLate(s: Series) {
  return s.highlights.hasOverdueStep || !!s.steps.find((x) => x.step === s.currentStep)?.isLate
}

/** Figma "SeriesCard": one series on the kanban board (presentational). */
export function SeriesCard({ series: s, className }: { series: Series; className?: string }) {
  const current = s.steps.find((x) => x.step === s.currentStep)
  const late = seriesIsLate(s)
  const startingSoon = !!s.currentStep && s.daysToStart != null && s.daysToStart >= 0 && s.daysToStart <= 3
  const meta = [unique(s.courses.map((c) => c.siteName)), unique(s.courses.map((c) => c.techniqueName)), unique(s.courses.map((c) => c.machineName))]
    .filter(Boolean)
    .join(' · ')
  const due = s.currentStep
    ? current?.dueDate
      ? `${duePrefix[s.currentStep] ?? 'Termín'} ${formatDateShort(current.dueDate)}`
      : 'Bez termínu'
    : s.startDate
      ? `Zahájeno ${formatDateShort(s.startDate)}`
      : 'Zahájeno'
  const assignee = s.currentStep ? s.currentAssigneeName : null
  const surname = assignee?.split(/\s+/)[0]

  return (
    <article
      className={cn(
        'flex flex-col gap-2.5 rounded-lg border border-line bg-surface px-3 py-3 shadow-card',
        late && 'border-[1.5px] border-warn',
        className,
      )}
    >
      <div className="flex items-start gap-2">
        <span className="pt-1 text-small font-medium text-muted tabular-nums">{s.code}</span>
        <div className="ml-auto flex flex-wrap justify-end gap-1">
          {late && <Pill tone="warn">Po termínu</Pill>}
          {s.highlights.missingPlanner && <Pill tone="caution">Chybí plánující</Pill>}
          {s.highlights.missingContouringDate && <Pill tone="caution">Bez data konturace</Pill>}
          {startingSoon && <Pill tone="brand">{capitalize(relativeDays(s.daysToStart))}</Pill>}
          {s.hasOpenDataIssue && <Pill tone="data">Datová chyba</Pill>}
        </div>
        <MoreHorizontal aria-hidden size={18} className="mt-1 shrink-0 text-muted" />
      </div>

      <div className="min-w-0">
        <div className="truncate text-h3 font-semibold">
          {s.lastName} {s.firstName}
        </div>
        <div className="text-caption text-muted tabular-nums">RČ {formatBirthNumber(s.birthNumber)}</div>
      </div>

      {meta && <div className="text-small text-ink-2">{meta}</div>}

      <StepStrip steps={s.steps} size="sm" />

      <div className="flex items-center gap-2 border-t border-line pt-2.5">
        <CalendarDays aria-hidden size={14} className={cn('shrink-0', late ? 'text-warn' : 'text-muted')} />
        <span className="shrink-0 text-caption text-ink-2 tabular-nums">{due}</span>
        {s.currentStep && (
          <span className="ml-auto flex min-w-0 items-center gap-1.5">
            <Avatar name={assignee} />
            <span className={cn('truncate text-caption', surname ? 'text-ink-2' : 'text-muted')}>{surname ?? 'Nepřiřazeno'}</span>
          </span>
        )}
      </div>
    </article>
  )
}
