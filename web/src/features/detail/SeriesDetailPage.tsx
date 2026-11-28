import { useCanGoBack, useNavigate, useParams, useRouter } from '@tanstack/react-router'
import { Archive, ArchiveRestore, ArrowLeft } from 'lucide-react'
import { MotionConfig } from 'motion/react'
import { useState, type ReactNode } from 'react'
import { useHasPermission } from '../../app/auth'
import { P } from '../../app/permissions'
import { PageHeader } from '../../components/shell/PageHeader'
import { Button } from '../../components/ui/Button'
import { InfoHint } from '../../components/ui/InfoHint'
import { toast } from '../../components/ui/toast'
import { cn } from '../../lib/cn'
import { errorText } from '../../ui/errors'
import { formatDate, relativeDays } from '../../ui/format'
import { ErrorBox, Loading } from '../../ui/States'
import { PatientBanner } from '../intake-manual/PatientBanner'
import { useArchiveSeries, useLookups, useSeriesDetail, type SeriesDetail } from '../series/queries'
import { STEP_LABELS } from '../series/steps'
import { Badge, Missing } from './Badge'
import { Card, CardHeader } from './Card'
import { CoursesSection } from './CoursesSection'
import { DatesDialog } from './DatesDialog'
import { DetailTabs } from './DetailTabs'
import { DetailTree, sectionId } from './DetailTree'
import { ContoursDrawer } from './contours/ContoursDrawer'
import { useContoursParam } from './contours/useContoursParam'
import { LocationCard } from './LocationCard'
import { StepTimeline } from './StepTimeline'

export function SeriesDetailPage() {
  const id = Number(useParams({ from: '/_app/series/$id' }).id)
  const { data: s, isLoading, error } = useSeriesDetail(id)

  return (
    <MotionConfig reducedMotion="user">
      <PageHeader
        title={s ? `${s.patient.lastName} ${s.patient.firstName}` : 'Detail série'}
        subtitle={s && <Subtitle s={s} />}
        actions={
          <>
            <BackButton />
            {s && <Actions s={s} />}
          </>
        }
      />
      {isLoading && (
        <Card>
          <Loading />
        </Card>
      )}
      {error && (
        <Card className="p-4">
          <ErrorBox error={error} />
        </Card>
      )}
      {s && <DetailBody key={s.id} s={s} />}
    </MotionConfig>
  )
}

/** The chosen course is shared by the tree, the course map and the contours drawer. */
function DetailBody({ s }: { s: SeriesDetail }) {
  const [completing, setCompleting] = useState<number | null>(null)
  const { courseId: openCourse } = useContoursParam()
  const [courseId, setCourseId] = useState<number | null>(
    () => (s.courses.find((c) => c.id === openCourse) ?? s.courses.find((c) => c.isActive) ?? s.courses[0])?.id ?? null,
  )
  const [node, setNode] = useState<string | null>(`series-${s.id}`)
  const course = s.courses.find((c) => c.id === courseId) ?? s.courses[0] ?? null

  const selectCourse = (id: number) => {
    setCourseId(id)
    setNode(`course-${id}`)
  }
  const onTreeChange = (value: string) => {
    setNode(value)
    const m = /^course-(\d+)$/.exec(value)
    if (m) setCourseId(Number(m[1]))
  }

  return (
    <div className="grid items-start gap-5 lg:grid-cols-[15rem_minmax(0,1fr)] 2xl:grid-cols-[17rem_minmax(0,1fr)]">
      <div className="flex flex-col gap-5 max-lg:hidden lg:sticky lg:top-7 lg:max-h-[calc(100dvh-3.5rem)] lg:overflow-y-auto">
        <DetailTree s={s} value={node} onValueChange={onTreeChange} />
        <LocationCard courses={s.courses} selected={course?.id ?? null} onSelect={selectCourse} />
      </div>
      <div className="flex min-w-0 flex-col gap-5">
        <PatientCard s={s} />
        {s.dataIssues.length > 0 && <DataIssues s={s} />}
        <StepTimeline s={s} completing={completing} onCompletingChange={setCompleting} contoursCourseId={course?.id ?? null} />
        <CoursesSection s={s} onOpenContours={selectCourse} />
        <DetailTabs s={s} />
      </div>
      <ContoursDrawer s={s} />
    </div>
  )
}

function BackButton() {
  const router = useRouter()
  const navigate = useNavigate()
  const canGoBack = useCanGoBack()
  return (
    <Button
      variant="ghost"
      icon={ArrowLeft}
      className="text-muted hover:text-ink"
      onClick={() => (canGoBack ? router.history.back() : void navigate({ to: '/' }))}
    >
      {canGoBack ? 'Zpět na seznam' : 'Přehled sérií'}
    </Button>
  )
}

function useCurrentStepLabel(s: SeriesDetail) {
  const { data: lookups } = useLookups()
  return s.currentStep ? (lookups?.steps.find((x) => x.step === s.currentStep)?.displayName ?? STEP_LABELS[s.currentStep]) : null
}

/** "Série X · RČ … · Aktuálně: krok" on one line (the page header truncates it). */
function Subtitle({ s }: { s: SeriesDetail }) {
  const current = useCurrentStepLabel(s)
  return (
    <>
      Série {s.code} · <span className="tabular-nums">RČ {s.patient.birthNumber}</span> ·{' '}
      {current ? `Aktuálně: ${current}` : 'Vše hotovo'}
    </>
  )
}

function Actions({ s }: { s: SeriesDetail }) {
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
        <Button variant="secondary" icon={s.isArchived ? ArchiveRestore : Archive} onClick={toggleArchive}>
          {s.isArchived ? 'Vrátit z archivu' : 'Archivovat'}
        </Button>
      )}
    </>
  )
}

/** Who the series is for, then its concrete facts: diagnosis, sites, courses and the key dates. */
function PatientCard({ s }: { s: SeriesDetail }) {
  const current = useCurrentStepLabel(s)
  const sites = [...new Set(s.courses.filter((c) => c.isActive && c.siteName).map((c) => c.siteName!))]
  const openIssues = s.dataIssues.filter((d) => d.status === 'Open').length

  return (
    <Card id={sectionId.patient} aria-labelledby="series-title" className="@container scroll-mt-7">
      <div className="overflow-hidden rounded-t-lg">
        <PatientBanner patient={s.patient} />
      </div>
      <CardHeader
        id="series-title"
        title={`Série ${s.code}`}
        meta={s.legacyCode && s.legacyCode !== s.code ? `Access ${s.legacyCode}` : undefined}
        actions={
          <div className="flex flex-wrap items-center gap-1.5">
            {current ? <Badge tone="brand">Aktuálně: {current}</Badge> : <Badge tone="ok">Vše hotovo</Badge>}
            {s.highlights.hasOverdueStep && <Badge tone="warn">Po termínu</Badge>}
            {s.highlights.missingContouringDate && <Badge tone="caution">Chybí datum zakreslení</Badge>}
            {s.highlights.missingPlanner && <Badge tone="caution">Chybí plánující</Badge>}
            {openIssues > 0 && <Badge tone="caution">Datová chyba</Badge>}
            {s.isArchived && <Badge tone="none">Archivováno</Badge>}
          </div>
        }
      />
      <dl className="m-0 grid grid-cols-2 gap-x-6 gap-y-4 border-t border-line px-5 py-4 @2xl:grid-cols-4">
        <Fact label="Diagnóza">
          <Missing />
        </Fact>
        <Fact label="Lokalita">{sites.length > 0 ? sites.join(', ') : <Missing />}</Fact>
        <Fact label="Kurzy" wide>
          {s.courses.length > 0 ? s.courses.map((c) => c.code).join(', ') : <Missing />}
        </Fact>
        <Fact label="CT simulace" hint="Den CT simulace; termín stažení dat je následující pracovní den.">
          {formatDate(s.ctSimulationDate) || <Missing />}
        </Fact>
        <Fact label="Zakreslení" hint="Termín konturace (krok K); od něj se počítá termín plánování.">
          {formatDate(s.contouringDate) || <Missing />}
        </Fact>
        <Fact label="Zahájení" extra={s.startDate && s.daysToStart !== null ? relativeDays(s.daysToStart) : undefined}>
          {formatDate(s.startDate) || <Missing />}
        </Fact>
        <Fact
          label="R&V (OVS)"
          hint="Datum zadání do R&V: poslední pracovní den před zahájením (bez víkendů a svátků). Počítá se samo z data zahájení."
        >
          {formatDate(s.recordAndVerifyDate) || <Missing />}
        </Fact>
        {s.note && (
          <Fact label="Poznámka" full>
            <span className="font-normal whitespace-pre-line">{s.note}</span>
          </Fact>
        )}
      </dl>
    </Card>
  )
}

function Fact({
  label,
  hint,
  extra,
  wide,
  full,
  children,
}: {
  label: string
  hint?: string
  extra?: ReactNode
  wide?: boolean
  full?: boolean
  children: ReactNode
}) {
  return (
    <div className={cn('min-w-0', wide && '@2xl:col-span-2', full && 'col-span-full')}>
      <dt className="flex items-center gap-1 text-caption text-muted">
        {label}
        {hint && <InfoHint label={label}>{hint}</InfoHint>}
      </dt>
      <dd className="m-0 mt-0.5 flex flex-wrap items-baseline gap-x-2 text-body font-medium text-ink tabular-nums">
        {children}
        {extra && <span className="text-small font-normal text-muted">{extra}</span>}
      </dd>
    </div>
  )
}

function DataIssues({ s }: { s: SeriesDetail }) {
  const open = s.dataIssues.filter((d) => d.status === 'Open').length
  return (
    <Card aria-labelledby="issues-title">
      <CardHeader id="issues-title" title="Datové chyby" meta={open > 0 ? `${open} otevřené` : 'vše vyřešeno'} />
      <ul className="m-0 flex list-none flex-col border-t border-line p-0">
        {s.dataIssues.map((d) => (
          <li
            key={d.id}
            className={cn('flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-line px-5 py-2.5 text-body first:border-t-0', d.status !== 'Open' && 'text-muted')}
          >
            {d.status === 'Open' ? <Badge tone="caution">Otevřená</Badge> : <Badge tone="ok">Vyřešená</Badge>}
            {d.detail}
          </li>
        ))}
      </ul>
    </Card>
  )
}
