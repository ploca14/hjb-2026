import { createFileRoute } from '@tanstack/react-router'
import { RequirePermission } from '../../app/HomePage'
import { P } from '../../app/permissions'
import { ClassicTablePage } from '../../features/classic/ClassicTablePage'
import { seriesSearchSchema } from '../../features/series/search'

export const Route = createFileRoute('/_app/classic')({
  validateSearch: seriesSearchSchema,
  component: () => (
    <RequirePermission permission={P.seriesRead}>
      <ClassicTablePage />
    </RequirePermission>
  ),
})
