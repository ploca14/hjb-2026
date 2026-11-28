import { createFileRoute } from '@tanstack/react-router'
import { RequirePermission } from '../../app/HomePage'
import { P } from '../../app/permissions'
import { KanbanPage } from '../../features/kanban/KanbanPage'
import { seriesSearchSchema } from '../../features/series/search'

export const Route = createFileRoute('/_app/kanban')({
  validateSearch: seriesSearchSchema,
  component: () => (
    <RequirePermission permission={P.seriesRead}>
      <KanbanPage />
    </RequirePermission>
  ),
})
