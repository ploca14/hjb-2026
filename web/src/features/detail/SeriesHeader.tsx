import { useNavigate } from '@tanstack/react-router'
import { Menu, MenuContent, MenuItem, MenuItemIndicator, MenuRadioGroup, MenuRadioItem, MenuTrigger } from '@ui-sdk/react/menu'
import { Archive, ArchiveRestore, Check, ChevronDown, Ellipsis } from 'lucide-react'
import { useHasPermission } from '../../app/auth'
import { P } from '../../app/permissions'
import { buttonClass } from '../../components/ui/Button'
import { CopyText } from '../../components/ui/CopyText'
import { toast } from '../../components/ui/toast'
import { cn } from '../../lib/cn'
import { errorText } from '../../ui/errors'
import { ageOn, birthFacts, birthNumberDigits, formatBirthNumber } from '../intake-manual/birthNumber'
import { useArchiveSeries, useLookups, type SeriesDetail, type SeriesListItem } from '../series/queries'
import { menuContent, menuItem, seriesToday, usePatientSeries } from './shared'
import { STEP_LABELS } from '../series/steps'

function useStepName() {
  const { data: lookups } = useLookups()
  return (step: SeriesDetail['currentStep']) => (step ? (lookups?.steps.find((x) => x.step === step)?.displayName ?? STEP_LABELS[step]) : null)
}

/**
 * „Série C1 ▾“ next to the patient's name: the patient's other series, archived ones marked. Picking one opens it.
 * Only where the patient tree doesn't fit; the tree does the same job on wide screens.
 */
export function SeriesSwitcher({ s, className }: { s: SeriesDetail; className?: string }) {
  const navigate = useNavigate()
  const stepName = useStepName()
  const loaded = usePatientSeries(s.patient.id)
  const series: Pick<SeriesListItem, 'id' | 'code' | 'isArchived' | 'currentStep'>[] =
    loaded.length > 0 ? [...loaded].sort((a, b) => a.number - b.number) : [s]

  return (
    <Menu>
      <MenuTrigger
        aria-label={`Série ${s.code}${s.isArchived ? ', archivovaná' : ''}. Přepnout na jinou sérii pacienta`}
        className={cn(buttonClass({ variant: 'secondary', size: 'sm' }), 'group shrink-0 pr-2 text-body', className)}
      >
        Série {s.code}
        {s.isArchived && <span className="text-small font-normal text-muted">archiv</span>}
        <ChevronDown aria-hidden size={16} className="text-muted transition-[rotate] duration-200 ease-out group-data-open:rotate-180 motion-reduce:transition-none" />
      </MenuTrigger>
      <MenuContent sideOffset={4} align="start" className={menuContent}>
        <MenuRadioGroup
          value={String(s.id)}
          onValueChange={(v) => {
            if (Number(v) !== s.id) void navigate({ to: '/series/$id', params: { id: v }, search: (p: { od?: string }) => ({ od: p.od }) as never })
          }}
        >
          {series.map((x) => (
            <MenuRadioItem key={x.id} value={String(x.id)} className={menuItem}>
              <MenuItemIndicator keepMounted className="inline-flex size-4 shrink-0 items-center justify-center data-unchecked:invisible">
                <Check aria-hidden size={14} />
              </MenuItemIndicator>
              <span className="font-medium">Série {x.code}</span>
              <span className={cn('ml-auto inline-flex items-center gap-1 pl-4 text-small text-muted')}>
                {x.isArchived ? (
                  <>
                    <Archive aria-hidden size={13} />
                    archivovaná
                  </>
                ) : (
                  (stepName(x.currentStep) ?? 'vše hotovo')
                )}
              </span>
            </MenuRadioItem>
          ))}
        </MenuRadioGroup>
      </MenuContent>
    </Menu>
  )
}

const years = (n: number) => (n === 1 ? 'rok' : n >= 2 && n <= 4 ? 'roky' : 'let')

/** One quiet line: RČ · věk · pohlaví · lokality. */
export function SeriesSubtitle({ s }: { s: SeriesDetail }) {
  const digits = birthNumberDigits(s.patient.birthNumber)
  const [y, m, d] = seriesToday(s).split('-').map(Number)
  const today = new Date(y!, m! - 1, d!)
  const { birthDate, sex } = birthFacts(s.patient.birthNumber, today)
  const age = birthDate ? ageOn(birthDate, today) : null
  const sites = [...new Set(s.courses.filter((c) => c.isActive && c.siteName).map((c) => c.siteName!))]
  const parts = [
    age !== null && `${age} ${years(age)}`,
    sex && (sex === 'female' ? 'žena' : 'muž'),
    sites.length > 0 ? sites.join(', ') : 'lokalita nezadána',
  ].filter(Boolean)
  return (
    <>
      <CopyText value={formatBirthNumber(digits)} what="Rodné číslo" className="tabular-nums">
        RČ {formatBirthNumber(digits)}
      </CopyText>
      {parts.map((p) => ` · ${p}`)}
    </>
  )
}

/** Access refuses to archive a series without these, with exactly this message (AC-WF-08). */
const ARCHIVE_MISSING_PEOPLE = 'Pacienta nelze archivovat, není vyplněný lékař nebo plánující fyzik!'

/**
 * Access's „lékař“ and „plánující fyzik“ are the series' Konturace and Plánování assignees (the list's Lékař and
 * Plánuje columns, and what ARIA hears).
 */
function missingArchivePeople(s: Pick<SeriesDetail, 'steps'>): boolean {
  const assigned = (step: 'Contouring' | 'Planning') => s.steps.some((x) => x.step === step && x.courseId === null && x.assigneeUserId !== null)
  return !assigned('Contouring') || !assigned('Planning')
}

/** The rare series actions (archive) behind ⋯. Dates are edited under the step strip, next to them. */
export function SeriesActions({ s }: { s: SeriesDetail }) {
  const has = useHasPermission()
  const archive = useArchiveSeries()

  const setArchived = (isArchived: boolean, undo: boolean): Promise<unknown> => {
    // Only archiving is checked; a series already in the archive can always come back.
    if (isArchived && missingArchivePeople(s)) {
      toast({ title: 'Archivace se nezdařila', description: ARCHIVE_MISSING_PEOPLE, tone: 'warn' })
      return Promise.resolve()
    }
    return archive.mutateAsync({ id: s.id, isArchived }).then(
      (d) =>
        toast({
          title: d.isArchived ? 'Série archivována' : 'Série vrácena z archivu',
          description: `Série ${d.code}`,
          tone: 'ok',
          // A misclick on ⋯ → Archivovat is one press away from being undone; the undo itself offers no undo.
          action: undo ? { label: 'Vrátit', onAction: () => setArchived(!isArchived, false) } : undefined,
        }),
      (e) => toast({ title: 'Archivace se nezdařila', description: errorText(e), tone: 'warn' }),
    )
  }

  return (
    <>
      {has(P.archiveManage) && (
        <Menu>
          <MenuTrigger aria-label="Další akce série" className={cn(buttonClass({ variant: 'secondary' }), 'w-10 px-0')}>
            <Ellipsis aria-hidden size={18} />
          </MenuTrigger>
          <MenuContent sideOffset={4} align="end" className={cn(menuContent, 'min-w-48')}>
            <MenuItem
              value="archive"
              onSelect={() => void setArchived(!s.isArchived, true)}
              className={menuItem}
              data-agent-confirm={s.isArchived ? `Vrátí sérii ${s.code} z archivu.` : `Archivuje sérii ${s.code}.`}
            >
              {s.isArchived ? <ArchiveRestore aria-hidden size={16} /> : <Archive aria-hidden size={16} />}
              {s.isArchived ? 'Vrátit z archivu' : 'Archivovat'}
            </MenuItem>
          </MenuContent>
        </Menu>
      )}
    </>
  )
}
