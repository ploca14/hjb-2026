import { CalendarDays } from 'lucide-react'
import type { Schemas } from '../../app/api'
import { cn } from '../../lib/cn'
import { formatDateShort, relativeDays } from '../../ui/format'
import { Avatar } from '../ui/Avatar'
import { Pill, type PillTone } from '../ui/Pill'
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

type Flag = { tone: PillTone; label: string }

/** Most urgent first: the card shows the first one and counts the rest. */
function flagsOf(s: Series): Flag[] {
  const startingSoon = !!s.currentStep && s.daysToStart != null && s.daysToStart >= 0 && s.daysToStart <= 3
  const flags: (Flag | false)[] = [
    seriesIsLate(s) && { tone: 'warn', label: 'Po termínu' },
    s.highlights.missingPlanner && { tone: 'caution', label: 'Chybí plánující' },
    s.highlights.missingContouringDate && { tone: 'caution', label: 'Bez data konturace' },
    startingSoon && { tone: 'brand', label: capitalize(relativeDays(s.daysToStart)) },
    s.hasOpenDataIssue && { tone: 'data', label: 'Datová chyba' },
  ]
  return flags.filter((f): f is Flag => !!f)
}

const compactPill = 'min-w-0 shrink gap-1 py-0.5 pr-2 pl-2 text-caption'

/** Figma "SeriesCard": one series on the kanban board (presentational). Narrow cards drop secondary text. */
export function SeriesCard({ series: s, className }: { series: Series; className?: string }) {
  const current = s.steps.find((x) => x.step === s.currentStep)
  const late = seriesIsLate(s)
  const [flag, ...more] = flagsOf(s)
  const meta = [unique(s.courses.map((c) => c.siteName)), unique(s.courses.map((c) => c.techniqueName)), unique(s.courses.map((c) => c.machineName))]
    .filter(Boolean)
    .join(' · ')
  const [prefix, date] = s.currentStep
    ? current?.dueDate
      ? [duePrefix[s.currentStep] ?? 'Termín', formatDateShort(current.dueDate)]
      : ['', 'Bez termínu']
    : s.startDate
      ? ['Zahájeno', formatDateShort(s.startDate)]
      : ['', 'Zahájeno']
  const assignee = s.currentStep ? s.currentAssigneeName : null
  const surname = assignee?.split(/\s+/)[0]

  return (
    <article
      className={cn(
        '@container flex flex-col gap-2 rounded-lg border border-line bg-surface p-2.5 shadow-card',
        late && 'border-[1.5px] border-warn',
        className,
      )}
    >
      <div className="flex min-w-0 items-center gap-1.5">
        <span className="shrink-0 text-small font-medium text-muted tabular-nums">{s.code}</span>
        {flag && (
          <div className="ml-auto flex min-w-0 items-center gap-1">
            <Pill tone={flag.tone} className={compactPill}>
              <span className="truncate">{flag.label}</span>
            </Pill>
            {more.length > 0 && (
              <span
                title={more.map((f) => f.label).join(', ')}
                className="shrink-0 rounded-full bg-subtle px-1.5 py-0.5 text-caption font-medium text-ink-2 tabular-nums"
              >
                +{more.length}
              </span>
            )}
          </div>
        )}
      </div>

      <div className="min-w-0">
        <div className="truncate text-body font-semibold" title={`${s.lastName} ${s.firstName}`}>
          {s.lastName} {s.firstName}
        </div>
        <div className="text-caption text-muted tabular-nums">RČ {formatBirthNumber(s.birthNumber)}</div>
      </div>

      {meta && (
        <div className="truncate text-caption text-ink-2" title={meta}>
          {meta}
        </div>
      )}

      <StepStrip steps={s.steps} size="sm" />

      <div className="flex min-w-0 items-center gap-1.5 border-t border-line pt-2">
        <CalendarDays aria-hidden size={14} className={cn('shrink-0', late ? 'text-warn' : 'text-muted')} />
        <span className="shrink-0 text-caption text-ink-2 tabular-nums">
          {prefix && <span className="hidden @[11rem]:inline">{prefix} </span>}
          {date}
        </span>
        {s.currentStep && (
          <span className="ml-auto flex min-w-0 items-center gap-1.5" title={assignee ?? 'Nepřiřazeno'}>
            <Avatar name={assignee} />
            <span className={cn('hidden truncate text-caption @[15rem]:inline', surname ? 'text-ink-2' : 'text-muted')}>
              {surname ?? 'Nepřiřazeno'}
            </span>
          </span>
        )}
      </div>
    </article>
  )
}
