import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'
import { RequirePermission } from '../../app/HomePage'
import { P } from '../../app/permissions'
import { ArchivePage } from '../../features/archive/ArchivePage'

/** Archiv pacientů: search (?q=, RČ or name; the router reads digits as a number), Souhrnný režim (?mode=summary) and the page (?p=). */
const archiveSearchSchema = z.object({
  q: z.union([z.string(), z.number()]).transform(String).optional().catch(undefined),
  mode: z.enum(['summary']).optional().catch(undefined),
  p: z.coerce.number().int().positive().optional().catch(undefined),
})

export const Route = createFileRoute('/_app/archive')({
  validateSearch: archiveSearchSchema,
  component: () => (
    <RequirePermission permission={P.seriesRead}>
      <ArchivePage />
    </RequirePermission>
  ),
})
