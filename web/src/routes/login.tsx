import { createFileRoute, redirect } from '@tanstack/react-router'
import { z } from 'zod'
import { meQuery } from '../app/auth'
import { LoginPage } from '../app/LoginPage'

/** `?redirect=/series/52`: where a link opened while signed out (an e-mail, a bookmark) goes after login. Same-site paths only. */
const loginSearchSchema = z.object({
  redirect: z
    .string()
    .regex(/^\/(?![/\\])/)
    .optional()
    .catch(undefined),
})

export const Route = createFileRoute('/login')({
  validateSearch: loginSearchSchema,
  beforeLoad: async ({ context, search }) => {
    if (await context.queryClient.ensureQueryData(meQuery)) throw redirect({ href: search.redirect ?? '/' })
  },
  component: LoginPage,
})
