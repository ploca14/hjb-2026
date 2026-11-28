import { CalendarDays } from 'lucide-react'
import { memo } from 'react'
import type { Schemas } from '../../app/api'
import { cn } from '../../lib/cn'
import { formatDate, formatDateShort, relativeDays } from '../../ui/format'
import { Avatar } from '../ui/Avatar'
import { Pill, type PillTone } from '../ui/Pill'
import { Tooltip, TruncatedText } from '../ui/Tooltip'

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

type Flag = { tone: PillTone; label: string; hint: string }

const STEP_NAMES: Partial<Record<Schemas['WorkflowStep'], string>> = {
  DataDownload: 'stažení dat',
  Contouring: 'konturace',
  Planning: 'plánování',
  Verification: 'ověření (QA)',
  RecordAndVerify: 'zadání do R&V',
  Start: 'zahájení',
}

function lateHint(s: Series) {
  const late = s.steps.filter((x) => x.isLate)
  const which = late.map((x) => `${STEP_NAMES[x.step] ?? x.shortCode}${x.dueDate ? ` (termín ${formatDateShort(x.dueDate)})` : ''}`).join(', ')
  return `${which ? `Po termínu: ${which}. ` : ''}Termín kroku už minul a krok není hotový. Dokončete ho, nebo se domluvte s řešitelem.`
}

/** Most urgent first: the card shows the first one and counts the rest. */
function flagsOf(s: Series): Flag[] {
  const startingSoon = !!s.currentStep && s.daysToStart != null && s.daysToStart >= 0 && s.daysToStart <= 3
  const flags: (Flag | false)[] = [
    seriesIsLate(s) && { tone: 'warn', label: 'Po termínu', hint: lateHint(s) },
    s.highlights.missingPlanner && {
      tone: 'caution',
      label: 'Chybí plánující',
      hint: 'Datum zakreslení je zadané, ale krok Plánování nemá přiřazeného fyzika. Přiřaďte ho v detailu série.',
    },
    s.highlights.missingContouringDate && {
      tone: 'caution',
      label: 'Bez data konturace',
      hint: 'Série nemá datum zakreslení, takže nejde spočítat termín konturace ani plánování. Doplňte ho v detailu série.',
    },
    startingSoon && {
      tone: 'brand',
      label: capitalize(relativeDays(s.daysToStart)),
      hint: `Ozařování začíná ${relativeDays(s.daysToStart)}${s.startDate ? ` (${formatDate(s.startDate)})` : ''}. Plán musí být ověřený a zadaný do R&V${s.recordAndVerifyDate ? ` do ${formatDate(s.recordAndVerifyDate)}` : ' den předem'}.`,
    },
    s.hasOpenDataIssue && {
      tone: 'data',
      label: 'Datová chyba',
      hint: 'Záznam převzatý z Accessu porušuje pravidlo nové databáze (např. duplicitní číslo). Opraví ho správce v sekci Datové chyby.',
    },
  ]
  return flags.filter((f): f is Flag => !!f)
}

const compactPill = 'min-w-0 shrink gap-1 py-0.5 pr-2 pl-2 text-caption'

/**
 * Figma "SeriesCard": one series on the kanban board (presentational). Narrow cards drop secondary text. Memoized:
 * the board re-renders every card on each drag step and refetch, and a card only changes with its series object.
 */
export const SeriesCard = memo(function SeriesCard({ series: s, className }: { series: Series; className?: string }) {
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
        // The thicker late edge is a ring, not a wider border, so a late card is exactly as tall as the others.
        late && 'border-warn ring-[0.5px] ring-warn',
        className,
      )}
    >
      {/* min-h-5: the row is as tall with or without a flag pill. */}
      <div className="flex min-h-5 min-w-0 items-center gap-1.5">
        <span className="shrink-0 text-small font-medium text-muted tabular-nums">{s.code}</span>
        {flag && (
          <div className="ml-auto flex min-w-0 items-center gap-1">
            <Pill tone={flag.tone} hint={flag.hint} className={compactPill}>
              <span className="truncate">{flag.label}</span>
            </Pill>
            {more.length > 0 && (
              <Tooltip
                aria-label={`Další upozornění: ${more.map((f) => f.label).join(', ')}`}
                content={
                  <span className="flex flex-col gap-1">
                    <span className="font-semibold">Další upozornění</span>
                    {more.map((f) => (
                      <span key={f.label}>
                        <span className="font-medium">{f.label}:</span> <span className="text-on-strong/75">{f.hint}</span>
                      </span>
                    ))}
                  </span>
                }
                contentClassName="max-w-72"
                className="shrink-0 cursor-help rounded-full bg-subtle px-1.5 py-0.5 text-caption font-medium text-ink-2 tabular-nums"
              >
                +{more.length}
              </Tooltip>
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

      {/* Always one line, so every card in a column has the same rhythm. No step strip: the column already says the step. */}
      {meta ? (
        <TruncatedText text={meta} className="text-caption text-ink-2" />
      ) : (
        <span className="text-caption text-muted">{s.courses.length ? 'Bez lokality' : 'Bez kurzu'}</span>
      )}

      {/* min-h: 24 px avatar row + pt-2 + border, so a started series (no assignee) keeps the same card height. */}
      <div className="flex min-h-[33px] min-w-0 items-center gap-1.5 border-t border-line pt-2">
        <CalendarDays aria-hidden size={14} className={cn('shrink-0', late ? 'text-warn' : 'text-muted')} />
        <span className="shrink-0 text-caption text-ink-2 tabular-nums">
          {prefix && <span className="hidden @[11rem]:inline">{prefix} </span>}
          {date}
        </span>
        {s.currentStep && (
          <Tooltip
            content={assignee ? `Řešitel aktuálního kroku: ${assignee}` : 'Aktuální krok nemá řešitele. Přiřaďte ho v detailu série.'}
            className="ml-auto flex min-w-0 items-center gap-1.5"
          >
            <Avatar name={assignee} />
            <span className={cn('hidden truncate text-caption @[15rem]:inline', surname ? 'text-ink-2' : 'text-muted')}>
              {surname ?? 'Nepřiřazeno'}
            </span>
          </Tooltip>
        )}
      </div>
    </article>
  )
})
