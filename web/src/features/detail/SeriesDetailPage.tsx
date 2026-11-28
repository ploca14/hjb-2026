import { useCanGoBack, useNavigate, useParams, useRouter } from '@tanstack/react-router'
import { Archive, ArchiveRestore, ArrowLeft, Check } from 'lucide-react'
import { MotionConfig } from 'motion/react'
import { useState, type ReactNode } from 'react'
import { useHasPermission, useMe } from '../../app/auth'
import { P } from '../../app/permissions'
import { StepProgress } from '../../components/detail/StepProgress'
import { stepLabel } from '../../components/detail/stepState'
import { Button } from '../../components/ui/Button'
import { Pill } from '../../components/ui/Pill'
import { toast } from '../../components/ui/toast'
import { cn } from '../../lib/cn'
import { errorText } from '../../ui/errors'
import { formatDate, relativeDays } from '../../ui/format'
import { ErrorBox, Loading } from '../../ui/States'
import { useArchiveSeries, useLookups, useSeriesDetail, type SeriesDetail } from '../series/queries'
import { completeRefusal, STEP_LABELS } from '../series/steps'
import { EXPLICIT } from '../series/views'
import { DatesDialog } from './DatesDialog'
import { DetailTabs } from './DetailTabs'
import { StepTimeline } from './StepTimeline'

export function SeriesDetailPage() {
  const id = Number(useParams({ from: '/_app/series/$id' }).id)
  const { data: s, isLoading, error } = useSeriesDetail(id)
  const [completing, setCompleting] = useState<number | null>(null)

  return (
    <MotionConfig reducedMotion="user">
      <div className="mx-auto flex max-w-[1240px] flex-col gap-5">
        <BackLink />
        {isLoading && <Loading />}
        {error && <ErrorBox error={error} />}
        {s && (
          <>
            <Header
              s={s}
              onComplete={(stepId) => {
                setCompleting(stepId)
                document.getElementById(`step-${stepId}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
              }}
            />
            {s.dataIssues.length > 0 && <DataIssues s={s} />}
            <StepTimeline s={s} completing={completing} onCompletingChange={setCompleting} />
            <DetailTabs s={s} />
          </>
        )}
      </div>
    </MotionConfig>
  )
}

function BackLink() {
  const router = useRouter()
  const navigate = useNavigate()
  const canGoBack = useCanGoBack()
  return (
    <div>
      <Button
        variant="ghost"
        size="sm"
        icon={ArrowLeft}
        className="-ml-3 text-muted hover:text-ink"
        onClick={() => (canGoBack ? router.history.back() : void navigate({ to: '/', state: EXPLICIT }))}
      >
        {canGoBack ? 'Zpět na seznam' : 'Přehled sérií'}
      </Button>
    </div>
  )
}

function Header({ s, onComplete }: { s: SeriesDetail; onComplete: (stepId: number) => void }) {
  const has = useHasPermission()
  const { data: me } = useMe()
  const { data: lookups } = useLookups()
  const archive = useArchiveSeries()

  const current = s.currentStep
    ? (lookups?.steps.find((x) => x.step === s.currentStep)?.displayName ?? STEP_LABELS[s.currentStep])
    : null
  const currentStep = s.steps.find((x) => x.status === 'Open' && x.responsibleRole)
  const canComplete = currentStep && !completeRefusal(me, currentStep.responsibleRole, currentStep.displayName)
  const sites = [...new Set(s.courses.filter((c) => c.isActive && c.siteName).map((c) => c.siteName!))]
  const openIssues = s.dataIssues.filter((d) => d.status === 'Open').length

  const toggleArchive = () =>
    archive.mutateAsync({ id: s.id, isArchived: !s.isArchived }).then(
      (d) => toast({ title: d.isArchived ? 'Série archivována' : 'Série vrácena z archivu', description: `Série ${d.code}`, tone: 'ok' }),
      (e) => toast({ title: 'Archivace se nezdařila', description: errorText(e), tone: 'warn' }),
    )

  return (
    <section aria-label="Pacient a série" className="flex flex-col gap-5 rounded-lg border border-line bg-surface p-6 shadow-card">
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-4">
        <div className="min-w-0">
          <p className="m-0 text-label font-semibold tracking-(--text-label--letter-spacing) text-muted uppercase">
            Série {s.code}
            {s.legacyCode && s.legacyCode !== s.code && <span className="font-medium normal-case"> · Access {s.legacyCode}</span>}
          </p>
          <h1 className="m-0 mt-1 text-h1 font-semibold text-ink">
            {s.patient.lastName} {s.patient.firstName}
          </h1>
          <p className="m-0 mt-1 flex flex-wrap items-center gap-x-2 text-body text-muted">
            <span className="tabular-nums">RČ {s.patient.birthNumber}</span>
            {sites.length > 0 && (
              <>
                <span aria-hidden>·</span>
                <span className="text-ink-2">{sites.join(', ')}</span>
              </>
            )}
            {s.courses.length > 0 && (
              <>
                <span aria-hidden>·</span>
                <span>Kurzy {s.courses.map((c) => c.code).join(', ')}</span>
              </>
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {has(P.seriesEdit) && <DatesDialog s={s} />}
          {has(P.archiveManage) && (
            <Button variant="secondary" icon={s.isArchived ? ArchiveRestore : Archive} onClick={toggleArchive}>
              {s.isArchived ? 'Vrátit z archivu' : 'Archivovat'}
            </Button>
          )}
          {currentStep && canComplete && (
            <Button icon={Check} onClick={() => onComplete(currentStep.id)}>
              Dokončit {stepLabel(currentStep)}
            </Button>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {current ? <Pill tone="brand">Aktuálně: {current}</Pill> : <Pill tone="ok">Vše hotovo</Pill>}
        {s.highlights.hasOverdueStep && <Pill tone="warn">Po termínu</Pill>}
        {s.highlights.missingContouringDate && <Pill tone="caution">Chybí datum zakreslení</Pill>}
        {s.highlights.missingPlanner && <Pill tone="caution">Chybí plánující</Pill>}
        {openIssues > 0 && <Pill tone="caution">Datová chyba</Pill>}
        {s.isArchived && <Pill tone="neutral">Archivováno</Pill>}
      </div>

      <StepProgress steps={s.steps} />

      <dl className="m-0 grid grid-cols-2 gap-x-6 gap-y-3 border-t border-line pt-4 sm:grid-cols-4">
        <KeyDate label="CT simulace" value={formatDate(s.ctSimulationDate)} />
        <KeyDate label="Zakreslení" value={formatDate(s.contouringDate)} missing={!s.contouringDate} />
        <KeyDate
          label="Zahájení"
          value={formatDate(s.startDate)}
          extra={s.daysToStart !== null ? relativeDays(s.daysToStart) : undefined}
        />
        <KeyDate label="R&V (OVS)" value={formatDate(s.recordAndVerifyDate)} hint="Odvozeno: poslední pracovní den před zahájením" />
        {s.note && (
          <div className="col-span-full">
            <dt className="text-caption text-muted">Poznámka</dt>
            <dd className="m-0 mt-0.5 text-body whitespace-pre-line">{s.note}</dd>
          </div>
        )}
      </dl>
    </section>
  )
}

function KeyDate({ label, value, missing, extra, hint }: { label: string; value: string; missing?: boolean; extra?: ReactNode; hint?: string }) {
  return (
    <div title={hint}>
      <dt className="text-caption text-muted">{label}</dt>
      <dd className="m-0 mt-0.5 flex flex-wrap items-baseline gap-x-2 text-body font-medium tabular-nums">
        {missing ? <Pill tone="caution">chybí</Pill> : value || <span className="text-muted">–</span>}
        {extra && <span className="text-small font-normal text-muted">{extra}</span>}
      </dd>
    </div>
  )
}

function DataIssues({ s }: { s: SeriesDetail }) {
  return (
    <section aria-labelledby="issues-title" className="rounded-lg border border-line bg-surface px-5 py-4 shadow-card">
      <h2 id="issues-title" className="m-0 text-h3 font-semibold">
        Datové chyby
      </h2>
      <ul className="m-0 mt-2 flex list-none flex-col gap-1.5 p-0">
        {s.dataIssues.map((d) => (
          <li key={d.id} className={cn('flex flex-wrap items-center gap-2 text-body', d.status !== 'Open' && 'text-muted')}>
            <Pill tone={d.status === 'Open' ? 'caution' : 'ok'}>{d.status === 'Open' ? 'otevřená' : 'vyřešená'}</Pill>
            {d.detail}
          </li>
        ))}
      </ul>
    </section>
  )
}
