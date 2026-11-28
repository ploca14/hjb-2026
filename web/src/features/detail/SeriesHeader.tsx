import { useQuery } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { Menu, MenuContent, MenuItem, MenuItemIndicator, MenuRadioGroup, MenuRadioItem, MenuTrigger } from '@ui-sdk/react/menu'
import { Archive, ArchiveRestore, Check, ChevronDown, Ellipsis } from 'lucide-react'
import { api, unwrap } from '../../app/api'
import { useHasPermission } from '../../app/auth'
import { P } from '../../app/permissions'
import { buttonClass } from '../../components/ui/Button'
import { toast } from '../../components/ui/toast'
import { cn } from '../../lib/cn'
import { errorText } from '../../ui/errors'
import { ageOn, birthFacts, birthNumberDigits, formatBirthNumber } from '../intake-manual/birthNumber'
import { useArchiveSeries, useLookups, type SeriesDetail, type SeriesListItem } from '../series/queries'
import { STEP_LABELS } from '../series/steps'
import { DatesDialog } from './DatesDialog'

const menuContent = cn(
  'm-0 min-w-56 rounded-md border border-line bg-surface p-1 text-ink shadow-pop',
  'origin-(--transform-origin) transition-[opacity,scale] duration-150 ease-out',
  'data-starting-style:scale-95 data-starting-style:opacity-0 data-ending-style:scale-95 data-ending-style:opacity-0 data-ending-style:duration-100',
  'motion-reduce:transition-opacity',
)

const menuItem = cn(
  'flex min-h-8 cursor-pointer items-center gap-2 rounded-sm py-1.5 pr-3 pl-2 text-body text-ink outline-none select-none',
  'data-highlighted:bg-subtle data-disabled:cursor-not-allowed data-disabled:text-muted',
)

const NO_SERIES: SeriesListItem[] = []

/** The patient's series, archived ones too. */
function usePatientSeries(patientId: number) {
  const { data } = useQuery({
    queryKey: ['series', 'patient', patientId],
    queryFn: () => unwrap(api.GET('/api/patients/{id}', { params: { path: { id: patientId } } })),
    staleTime: 30_000,
  })
  return data?.series ?? NO_SERIES
}

function useStepName() {
  const { data: lookups } = useLookups()
  return (step: SeriesDetail['currentStep']) => (step ? (lookups?.steps.find((x) => x.step === step)?.displayName ?? STEP_LABELS[step]) : null)
}

/** „Série C1 ▾“ next to the patient's name: the patient's other series, archived ones marked. Picking one opens it. */
export function SeriesSwitcher({ s }: { s: SeriesDetail }) {
  const navigate = useNavigate()
  const stepName = useStepName()
  const loaded = usePatientSeries(s.patient.id)
  const series: Pick<SeriesListItem, 'id' | 'code' | 'isArchived' | 'currentStep'>[] =
    loaded.length > 0 ? [...loaded].sort((a, b) => a.number - b.number) : [s]

  return (
    <Menu>
      <MenuTrigger
        aria-label={`Série ${s.code}${s.isArchived ? ', archivovaná' : ''}. Přepnout na jinou sérii pacienta`}
        className={cn(buttonClass({ variant: 'secondary', size: 'sm' }), 'group shrink-0 pr-2 text-body')}
      >
        Série {s.code}
        {s.isArchived && <span className="text-small font-normal text-muted">archiv</span>}
        <ChevronDown aria-hidden size={16} className="text-muted transition-[rotate] duration-200 ease-out group-data-open:rotate-180 motion-reduce:transition-none" />
      </MenuTrigger>
      <MenuContent sideOffset={4} align="start" className={menuContent}>
        <MenuRadioGroup
          value={String(s.id)}
          onValueChange={(v) => {
            if (Number(v) !== s.id) void navigate({ to: '/series/$id', params: { id: v } })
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
  const { birthDate, sex } = birthFacts(s.patient.birthNumber)
  const age = birthDate ? ageOn(birthDate) : null
  const sites = [...new Set(s.courses.filter((c) => c.isActive && c.siteName).map((c) => c.siteName!))]
  const parts = [
    age !== null && `${age} ${years(age)}`,
    sex && (sex === 'female' ? 'žena' : 'muž'),
    sites.length > 0 ? sites.join(', ') : 'lokalita nezadána',
  ].filter(Boolean)
  return (
    <>
      <span className="tabular-nums">RČ {formatBirthNumber(digits)}</span>
      {parts.map((p) => ` · ${p}`)}
    </>
  )
}

/** Upravit data, and the rarer actions (archive) behind ⋯. */
export function SeriesActions({ s }: { s: SeriesDetail }) {
  const has = useHasPermission()
  const archive = useArchiveSeries()

  const toggleArchive = () =>
    archive.mutateAsync({ id: s.id, isArchived: !s.isArchived }).then(
      (d) => toast({ title: d.isArchived ? 'Série archivována' : 'Série vrácena z archivu', description: `Série ${d.code}`, tone: 'ok' }),
      (e) => toast({ title: 'Archivace se nezdařila', description: errorText(e), tone: 'warn' }),
    )

  return (
    <>
      {has(P.seriesEdit) && <DatesDialog s={s} />}
      {has(P.archiveManage) && (
        <Menu>
          <MenuTrigger aria-label="Další akce série" className={cn(buttonClass({ variant: 'secondary' }), 'w-10 px-0')}>
            <Ellipsis aria-hidden size={18} />
          </MenuTrigger>
          <MenuContent sideOffset={4} align="end" className={cn(menuContent, 'min-w-48')}>
            <MenuItem value="archive" onSelect={toggleArchive} className={menuItem}>
              {s.isArchived ? <ArchiveRestore aria-hidden size={16} /> : <Archive aria-hidden size={16} />}
              {s.isArchived ? 'Vrátit z archivu' : 'Archivovat'}
            </MenuItem>
          </MenuContent>
        </Menu>
      )}
    </>
  )
}
