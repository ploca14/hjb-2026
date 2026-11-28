import { useCanGoBack, useNavigate, useParams, useRouter } from '@tanstack/react-router'
import { Archive, ArchiveRestore, ArrowLeft, Check } from 'lucide-react'
import { MotionConfig } from 'motion/react'
import { Fragment, useState, type ReactNode } from 'react'
import { useHasPermission, useMe } from '../../app/auth'
import { P } from '../../app/permissions'
import { PageHeader } from '../../components/shell/PageHeader'
import { StepProgress } from '../../components/detail/StepProgress'
import { stepLabel } from '../../components/detail/stepState'
import { Button } from '../../components/ui/Button'
import { InfoHint } from '../../components/ui/InfoHint'
import { Pill } from '../../components/ui/Pill'
import { toast } from '../../components/ui/toast'
import { cn } from '../../lib/cn'
import { errorText } from '../../ui/errors'
import { formatDate, relativeDays } from '../../ui/format'
import { ErrorBox, Loading } from '../../ui/States'
import { useArchiveSeries, useLookups, useSeriesDetail, type SeriesDetail } from '../series/queries'
import { completeRefusal, STEP_LABELS } from '../series/steps'
import { DatesDialog } from './DatesDialog'
import { DetailTabs } from './DetailTabs'
import { StepTimeline } from './StepTimeline'

export function SeriesDetailPage() {
  const id = Number(useParams({ from: '/_app/series/$id' }).id)
  const { data: s, isLoading, error } = useSeriesDetail(id)
  const [completing, setCompleting] = useState<number | null>(null)

  const complete = (stepId: number) => {
    setCompleting(stepId)
    document.getElementById(`step-${stepId}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }

  return (
    <MotionConfig reducedMotion="user">
      <PageHeader
        title={s ? `${s.patient.lastName} ${s.patient.firstName}` : 'Detail série'}
        subtitle={s && <Subtitle s={s} />}
        actions={
          <>
            <BackButton />
            {s && <Actions s={s} onComplete={complete} />}
          </>
        }
      />
      <div className="flex max-w-[1240px] flex-col gap-5">
        {isLoading && <Loading />}
        {error && <ErrorBox error={error} />}
        {s && (
          <>
            <Summary s={s} />
            {s.dataIssues.length > 0 && <DataIssues s={s} />}
            <StepTimeline s={s} completing={completing} onCompletingChange={setCompleting} />
            <DetailTabs s={s} />
          </>
        )}
      </div>
    </MotionConfig>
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

function Actions({ s, onComplete }: { s: SeriesDetail; onComplete: (stepId: number) => void }) {
  const has = useHasPermission()
  const { data: me } = useMe()
  const archive = useArchiveSeries()

  const currentStep = s.steps.find((x) => x.status === 'Open' && x.responsibleRole)
  const canComplete = currentStep && !completeRefusal(me, currentStep.responsibleRole, currentStep.displayName)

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
      {currentStep && canComplete && (
        <Button icon={Check} onClick={() => onComplete(currentStep.id)}>
          Dokončit {stepLabel(currentStep)}
        </Button>
      )}
    </>
  )
}

/** Where the series stands: sites and courses, status pills, step progress and the key dates. */
function Summary({ s }: { s: SeriesDetail }) {
  const current = useCurrentStepLabel(s)
  const sites = [...new Set(s.courses.filter((c) => c.isActive && c.siteName).map((c) => c.siteName!))]
  const openIssues = s.dataIssues.filter((d) => d.status === 'Open').length
  const facts: ReactNode[] = []
  if (sites.length > 0) facts.push(<span className="text-ink-2">{sites.join(', ')}</span>)
  if (s.courses.length > 0) facts.push(<span>Kurzy {s.courses.map((c) => c.code).join(', ')}</span>)
  if (s.legacyCode && s.legacyCode !== s.code) facts.push(<span>Access {s.legacyCode}</span>)

  return (
    <section aria-label="Pacient a série" className="flex flex-col gap-5 rounded-lg border border-line bg-surface p-6 shadow-card">
      {facts.length > 0 && (
        <p className="m-0 flex flex-wrap items-center gap-x-2 text-body text-muted">
          {facts.map((f, i) => (
            <Fragment key={i}>
              {i > 0 && <span aria-hidden>·</span>}
              {f}
            </Fragment>
          ))}
        </p>
      )}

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
        <KeyDate
          label="CT simulace"
          value={formatDate(s.ctSimulationDate)}
          hint="Den CT simulace; termín stažení dat je následující pracovní den."
        />
        <KeyDate
          label="Zakreslení"
          value={formatDate(s.contouringDate)}
          missing={!s.contouringDate}
          hint="Termín konturace (krok K); od něj se počítá termín plánování."
        />
        <KeyDate
          label="Zahájení"
          value={formatDate(s.startDate)}
          extra={s.daysToStart !== null ? relativeDays(s.daysToStart) : undefined}
        />
        <KeyDate
          label="R&V (OVS)"
          value={formatDate(s.recordAndVerifyDate)}
          hint="Datum zadání do R&V: poslední pracovní den před zahájením (bez víkendů a svátků). Počítá se samo z data zahájení."
        />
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
    <div>
      <dt className="flex items-center gap-1 text-caption text-muted">
        {label}
        {hint && <InfoHint label={label}>{hint}</InfoHint>}
      </dt>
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
