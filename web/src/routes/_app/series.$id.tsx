import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'
import { RequirePermission } from '../../app/HomePage'
import { P } from '../../app/permissions'
import { SeriesDetailPage } from '../../features/detail/SeriesDetailPage'

export const Route = createFileRoute('/_app/series/$id')({
  validateSearch: z.object({
    kontury: z.coerce.number().int().positive().optional().catch(undefined),
    zalozka: z.enum(['historie', 'integrace']).optional().catch(undefined),
  }),
  component: () => (
    <RequirePermission permission={P.seriesRead}>
      <SeriesDetailPage />
    </RequirePermission>
  ),
})
