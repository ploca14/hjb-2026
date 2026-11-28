import { useParams } from '@tanstack/react-router'
import { MotionConfig } from 'motion/react'
import { useState } from 'react'
import { PageHeader } from '../../components/shell/PageHeader'
import { ErrorBox, Loading } from '../../ui/States'
import { useSeriesDetail, type SeriesDetail } from '../series/queries'
import { Card } from './Card'
import { CoursesSection } from './CoursesSection'
import { DetailTabs } from './DetailTabs'
import { ContoursDrawer } from './contours/ContoursDrawer'
import { useContoursParam } from './contours/useContoursParam'
import { SeriesActions, SeriesSubtitle, SeriesSwitcher } from './SeriesHeader'
import { SummaryCard } from './SummaryCard'

/**
 * Series detail, „focus on the step“: who and which series in the header, then one card with the dates, the stepper
 * and the selected step (the only place with step actions), then the courses with a small body map, then history.
 */
export function SeriesDetailPage() {
  const id = Number(useParams({ from: '/_app/series/$id' }).id)
  const { data: s, isLoading, error } = useSeriesDetail(id)

  return (
    <MotionConfig reducedMotion="user">
      <PageHeader
        title={s ? `${s.patient.lastName} ${s.patient.firstName}` : 'Detail série'}
        titleAside={s && <SeriesSwitcher s={s} />}
        subtitle={s && <SeriesSubtitle s={s} />}
        actions={s && <SeriesActions s={s} />}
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

/** The chosen course is shared by the course rows, the body map, the Konturace step and the contours drawer. */
function DetailBody({ s }: { s: SeriesDetail }) {
  const { courseId: openCourse } = useContoursParam()
  const [courseId, setCourseId] = useState<number | null>(
    () => (s.courses.find((c) => c.id === openCourse) ?? s.courses.find((c) => c.isActive) ?? s.courses[0])?.id ?? null,
  )
  const course = s.courses.find((c) => c.id === courseId) ?? s.courses[0] ?? null

  return (
    <div className="flex min-w-0 flex-col gap-5">
      <SummaryCard s={s} contoursCourse={course} />
      <CoursesSection s={s} selected={course?.id ?? null} onSelect={setCourseId} />
      <DetailTabs s={s} />
      <ContoursDrawer s={s} />
    </div>
  )
}
