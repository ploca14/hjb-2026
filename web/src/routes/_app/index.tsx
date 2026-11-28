import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'
import { RequirePermission } from '../../app/HomePage'
import { P } from '../../app/permissions'
import { SeriesPage } from '../../features/series/SeriesPage'
import { seriesSearchSchema } from '../../features/series/search'

/** Přehled sérií: the shared series filters, the API sort of the table (?s=), the view (?v=, absent = preference) and the „Nová série“ dialog (?new=1). */
const seriesPageSearchSchema = seriesSearchSchema.extend({
  s: z.enum(['StartDate', 'StartDateDesc', 'ContouringDate', 'LastName', 'CreatedAtDesc']).optional().catch(undefined),
  v: z.enum(['table', 'kanban']).optional().catch(undefined),
  new: z.literal(1).optional().catch(undefined),
})

export const Route = createFileRoute('/_app/')({
  validateSearch: seriesPageSearchSchema,
  component: () => (
    <RequirePermission permission={P.seriesRead}>
      <SeriesPage />
    </RequirePermission>
  ),
})
