import { createFileRoute } from '@tanstack/react-router'
import { RequirePermission } from '../../../app/HomePage'
import { P } from '../../../app/permissions'
import { OutboxPage } from '../../../features/admin/OutboxPage'

export const Route = createFileRoute('/_app/admin/outbox')({
  component: () => (
    <RequirePermission permission={P.outboxRead}>
      <OutboxPage />
    </RequirePermission>
  ),
})
