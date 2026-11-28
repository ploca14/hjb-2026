import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { z } from 'zod'
import { RequirePermission } from '../../app/HomePage'
import { P } from '../../app/permissions'
import { ImportPage } from '../../features/intake/ImportPage'

export const Route = createFileRoute('/_app/import')({
  // `?zdroj=aria`: the ARIA tab, so it can be linked (e.g. from Provoz); no parameter = CT simulace.
  validateSearch: z.object({ zdroj: z.enum(['aria']).optional().catch(undefined) }),
  component: ImportRoute,
})

function ImportRoute() {
  const { zdroj } = Route.useSearch()
  const navigate = useNavigate({ from: '/import' })
  return (
    <RequirePermission permission={P.intakeRead}>
      <ImportPage
        tab={zdroj === 'aria' ? 'aria' : 'ct'}
        onTabChange={(tab) => void navigate({ search: { zdroj: tab === 'aria' ? 'aria' : undefined }, replace: true })}
      />
    </RequirePermission>
  )
}
