import { createFileRoute } from '@tanstack/react-router'
import { RequirePermission } from '../../app/HomePage'
import { P } from '../../app/permissions'
import { MyTasksPage } from '../../features/my/MyTasksPage'

export const Route = createFileRoute('/_app/my/tasks')({
  component: () => (
    <RequirePermission permission={P.stepComplete}>
      <MyTasksPage />
    </RequirePermission>
  ),
})
