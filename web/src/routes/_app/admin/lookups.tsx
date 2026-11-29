import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'
import { RequirePermission } from '../../../app/HomePage'
import { P } from '../../../app/permissions'
import { LookupsPage } from '../../../features/admin/LookupsPage'

/** Správa → Číselníky; ?tab= picks Lokality (default), Techniky, Přístroje, Lékaři or Fyzici. */
const searchSchema = z.object({
  tab: z.enum(['sites', 'techniques', 'machines', 'physicians', 'physicists']).optional().catch(undefined),
  q: z.string().optional().catch(undefined),
})

export const Route = createFileRoute('/_app/admin/lookups')({
  validateSearch: searchSchema,
  component: () => (
    <RequirePermission permission={P.lookupsManage}>
      <LookupsPage />
    </RequirePermission>
  ),
})
