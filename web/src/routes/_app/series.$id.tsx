import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'
import { RequirePermission } from '../../app/HomePage'
import { P } from '../../app/permissions'
import { ORIGINS } from '../../features/detail/origin'
import { SeriesDetailPage } from '../../features/detail/SeriesDetailPage'

export const Route = createFileRoute('/_app/series/$id')({
  validateSearch: z.object({
    zalozka: z.enum(['historie', 'integrace']).optional().catch(undefined),
    od: z.enum(ORIGINS).optional().catch(undefined),
  }),
  component: () => (
    <RequirePermission permission={P.seriesRead}>
      <SeriesDetailPage />
    </RequirePermission>
  ),
})
