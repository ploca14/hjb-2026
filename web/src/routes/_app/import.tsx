import { createFileRoute } from '@tanstack/react-router'
import { RequirePermission } from '../../app/HomePage'
import { P } from '../../app/permissions'
import { ImportPage } from '../../features/intake/ImportPage'

export const Route = createFileRoute('/_app/import')({
  component: () => (
    <RequirePermission permission={P.intakeRead}>
      <ImportPage />
    </RequirePermission>
  ),
})
