import { createFileRoute } from '@tanstack/react-router'
import { RequirePermission } from '../../app/HomePage'
import { P } from '../../app/permissions'
import { MyPatientsPage } from '../../features/my/MyPatientsPage'

export const Route = createFileRoute('/_app/my/patients')({
  component: () => (
    <RequirePermission permission={P.stepComplete}>
      <MyPatientsPage />
    </RequirePermission>
  ),
})
