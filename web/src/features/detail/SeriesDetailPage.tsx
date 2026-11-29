import { useParams, useSearch } from '@tanstack/react-router'
import { ArrowLeft } from 'lucide-react'
import { MotionConfig, useReducedMotion } from 'motion/react'
import { useEffect, useState } from 'react'
import { useMe } from '../../app/auth'
import { PageHeader } from '../../components/shell/PageHeader'
import { useUrlState } from '../../lib/useUrlState'
import { ButtonLink } from '../../components/ui/ButtonLink'
import { ErrorBox } from '../../ui/States'
import { useSeriesDetail, type SeriesDetail } from '../series/queries'
import { Card } from './Card'
import { CoursesSection } from './CoursesSection'
import { DetailAsideSkeleton, DetailHeaderSkeleton, DetailMainSkeleton } from './DetailSkeleton'
import { DetailTabs, type DetailTab } from './DetailTabs'
import { DetailTree } from './DetailTree'
import { NowCard } from './NowCard'
import { EditPatient } from './PatientDialog'
import { SeriesActions, SeriesSubtitle, SeriesSwitcher } from './SeriesHeader'
import { SeriesDates } from './SeriesDates'
import { SeriesOverview } from './SeriesOverview'
import { originTarget } from './origin'
import { treeValue } from './shared'

type View = { id: number; tab: DetailTab; courseId: number | null }

type TabParam = '' | 'historie' | 'integrace'
const TAB_PARAMS: readonly TabParam[] = ['', 'historie', 'integrace']
const TAB_OF: Record<TabParam, DetailTab> = { '': 'courses', historie: 'history', integrace: 'integration' }
const PARAM_OF: Record<DetailTab, TabParam> = { courses: '', history: 'historie', integration: 'integrace' }

/**
 * Series detail, „Co teď + záložky“: the patient tree on the left (wide screens), then who and which series, then
 * „Teď na řadě“ (the open step and the one action that finishes it) over the series overview (steps, dates, note),
 * both always on screen, then Kurzy, Historie and the log behind tabs.
 */
export function SeriesDetailPage() {
  const id = Number(useParams({ from: '/_app/series/$id' }).id)
  const { data: s, isLoading, error } = useSeriesDetail(id)
  const reduce = useReducedMotion()
  const od = useSearch({ from: '/_app/series/$id', select: (x) => x.od })
  const { data: me } = useMe()
  const back = od ? originTarget[od] : { to: '/' as const, label: 'Přehled sérií' }
  const backLabel = (me && 'roleLabels' in back && back.roleLabels?.[me.roleName]) || back.label

  // The tree stays while another series of the patient loads, so picking one in it doesn't make it blink.
  const [last, setLast] = useState<SeriesDetail | undefined>(s)
  if (s && s !== last) setLast(s)
  const treeSeries = s ?? last

  // The tab is in the URL (?zalozka=historie), so reload and Back from another page come back to it.
  const [tabParam, setTabParam] = useUrlState<TabParam>('zalozka', '', TAB_PARAMS)
  const tab = TAB_OF[tabParam]
  const [stored, setStored] = useState<Omit<View, 'tab'>>({ id, courseId: null })
  const view: View = { ...(stored.id === id ? stored : { id, courseId: null }), tab }
  const setView = (next: View) => {
    setStored({ id: next.id, courseId: next.courseId })
    if (next.tab !== tab) setTabParam(PARAM_OF[next.tab])
  }
  const course = s
    ? (s.courses.find((c) => c.id === view.courseId) ?? s.courses.find((c) => c.isActive) ?? s.courses[0] ?? null)
    : null

  // A course picked in the tree: show it in Kurzy once that tab has rendered.
  const [reveal, setReveal] = useState<{ courseId: number } | null>(null)
  useEffect(() => {
    if (!reveal) return
    const row = document.getElementById(`course-${reveal.courseId}`)
    const tabs = document.getElementById('detail-tabs')
    if (!row || !tabs) return
    tabs.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'nearest' })
    if (!reduce)
      row.animate([{ boxShadow: 'inset 3px 0 0 var(--color-brand)' }, { boxShadow: 'inset 3px 0 0 transparent' }], { duration: 1400, easing: 'ease-out' })
  }, [reveal, reduce])

  const openCourse = (courseId: number) => {
    setView({ id, tab: 'courses', courseId })
    setReveal({ courseId })
  }

  return (
    <MotionConfig reducedMotion="user">
      <div className="grid items-start gap-x-6 xl:grid-cols-[16rem_minmax(0,1fr)]">
        {/* Sticky under the page's top padding; taller than the viewport, it scrolls on its own (px/pb keep the card shadows). */}
        <aside className="max-xl:hidden xl:sticky xl:top-7 xl:-mx-1 xl:flex xl:max-h-[calc(100dvh-3.5rem)] xl:flex-col xl:gap-5 xl:overflow-y-auto xl:px-1 xl:pb-1 xl:[scrollbar-width:none]">
          {!treeSeries && isLoading && <DetailAsideSkeleton />}
          {treeSeries && (
            <DetailTree
              s={treeSeries}
              value={view.tab === 'courses' && view.courseId !== null ? treeValue.course(view.courseId) : treeValue.series(treeSeries.id)}
              onCourse={openCourse}
              onSeries={() => {
                setView({ ...view, courseId: null })
                window.scrollTo({ top: 0, behavior: reduce ? 'auto' : 'smooth' })
              }}
            />
          )}
          {s && <SeriesDates key={`dates-${s.id}`} s={s} layout="list" />}
        </aside>
        <div className="min-w-0">
          <ButtonLink to={back.to} variant="text" className="mb-2 inline-flex items-center gap-1 text-small text-ink-2" aria-label={`Zpět na ${backLabel}`}>
            <ArrowLeft aria-hidden size={14} />
            {backLabel}
          </ButtonLink>
          {!s && isLoading ? (
            <DetailHeaderSkeleton />
          ) : (
            <PageHeader
              title={s ? `${s.patient.lastName} ${s.patient.firstName}` : 'Detail série'}
              documentTitle={s ? `${s.patient.lastName} ${s.patient.firstName} · ${s.code}` : undefined}
              titleAside={
                s && (
                  <>
                    <EditPatient s={s} />
                    <SeriesSwitcher s={s} className="xl:hidden" />
                  </>
                )
              }
              subtitle={s && <SeriesSubtitle s={s} />}
              actions={s && <SeriesActions s={s} />}
            />
          )}
          {isLoading && <DetailMainSkeleton />}
          {error && (
            <Card className="p-4">
              <ErrorBox error={error} />
            </Card>
          )}
          {s && (
            <div key={s.id} className="flex min-w-0 flex-col gap-5">
              <NowCard s={s} />
              <Card aria-label="Průběh série" className="p-6">
                <SeriesOverview s={s} />
              </Card>
              <DetailTabs
                s={s}
                tab={view.tab}
                onTabChange={(tab) => setView({ ...view, tab })}
                courses={<CoursesSection s={s} selected={course?.id ?? null} onSelect={(courseId) => setView({ ...view, courseId })} />}
              />
            </div>
          )}
        </div>
      </div>
    </MotionConfig>
  )
}
