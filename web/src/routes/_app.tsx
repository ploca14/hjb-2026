import { createFileRoute, redirect } from '@tanstack/react-router'
import { meQuery } from '../app/auth'
import { AppShell } from '../components/shell/AppShell'

/** Everything behind login. A signed-out visitor comes back to the page they opened once they log in. */
export const Route = createFileRoute('/_app')({
  beforeLoad: async ({ context, location }) => {
    if (!(await context.queryClient.ensureQueryData(meQuery)))
      throw redirect({ to: '/login', search: { redirect: location.href === '/' ? undefined : location.href } })
  },
  component: () => <AppShell />,
})
