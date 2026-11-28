import { createFileRoute } from '@tanstack/react-router'
import { PreferredView, RequirePermission } from '../../app/HomePage'
import { P } from '../../app/permissions'
import { OverviewPage } from '../../features/series/OverviewPage'
import { seriesSearchSchema } from '../../features/series/search'

export const Route = createFileRoute('/_app/')({
  validateSearch: seriesSearchSchema,
  component: () => (
    <RequirePermission permission={P.seriesRead}>
      <PreferredView>
        <OverviewPage />
      </PreferredView>
    </RequirePermission>
  ),
})
