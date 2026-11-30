import { createFileRoute, redirect } from '@tanstack/react-router'
import { meQuery } from '../app/auth'
import { AppShell } from '../components/shell/AppShell'

/** Everything behind login. A signed-out visitor comes back to the page they opened once they log in. */
export const Route = createFileRoute('/_app')({
  beforeLoad: async ({ context, location }) => {
    const me = await context.queryClient.ensureQueryData(meQuery)
    if (!me) throw redirect({ to: '/login', search: { redirect: location.href === '/' ? undefined : location.href } })
    // An admin set this password (or it is the seeded admin's first login): only the password change is open.
    if (me.mustChangePassword && location.pathname !== '/account/password') throw redirect({ to: '/account/password', replace: true })
  },
  component: () => <AppShell />,
})
