import { createFileRoute, redirect } from '@tanstack/react-router'
import { meQuery } from '../app/auth'
import { AppShell } from '../components/shell/AppShell'

/** Everything behind login. */
export const Route = createFileRoute('/_app')({
  beforeLoad: async ({ context }) => {
    if (!(await context.queryClient.ensureQueryData(meQuery))) throw redirect({ to: '/login' })
  },
  component: () => <AppShell />,
})
