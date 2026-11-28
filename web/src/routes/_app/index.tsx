import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'
import { PreferredView, RequirePermission } from '../../app/HomePage'
import { P } from '../../app/permissions'
import { OverviewPage } from '../../features/series/OverviewPage'
import { seriesSearchSchema } from '../../features/series/search'

/** Přehled adds the API sort (?s=) to the shared series filters. */
const overviewSearchSchema = seriesSearchSchema.extend({
  s: z.enum(['StartDate', 'StartDateDesc', 'ContouringDate', 'LastName', 'CreatedAtDesc']).optional().catch(undefined),
})

export const Route = createFileRoute('/_app/')({
  validateSearch: overviewSearchSchema,
  component: () => (
    <RequirePermission permission={P.seriesRead}>
      <PreferredView>
        <OverviewPage />
      </PreferredView>
    </RequirePermission>
  ),
})
