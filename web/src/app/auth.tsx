import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { appToday, setAppToday } from '../lib/appToday'
import { P } from './permissions'
import { api, ApiError, unwrap, type Schemas } from './api'

export type Me = Schemas['MeDto']

/** The logged-in user, or null when not logged in. Also used by the router's auth guard. */
export const meQuery = queryOptions({
  queryKey: ['me'],
  queryFn: async (): Promise<Me | null> => {
    try {
      const me = await unwrap(api.GET('/api/auth/me'))
      setAppToday(me.today)
      return me
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) return null
      throw e
    }
  },
  staleTime: 60_000,
})

export function useMe() {
  return useQuery(meQuery)
}

/** The app's clinical „today“ (yyyy-MM-dd) from the server, not the browser's date. */
export function useAppToday() {
  const { data: me } = useMe()
  return me?.today ?? appToday()
}

/** Where a user lands after login: people who work assigned steps (step.complete) open their work list; whoever also manages users (admin) keeps the series overview. */
export function landingPath(me: Me): '/' | '/my/tasks' | '/account/password' {
  // After an admin set the password (or the seeded admin's first login) the server allows nothing but the change.
  if (me.mustChangePassword) return '/account/password'
  const has = (p: string) => me.permissions.includes(p)
  return has(P.stepComplete) && !has(P.usersManage) ? '/my/tasks' : '/'
}

export function useHasPermission() {
  const { data: me } = useMe()
  return (permission: string) => !!me?.permissions.includes(permission)
}

export function useLogin() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: Schemas['LoginRequest']) => unwrap(api.POST('/api/auth/login', { body })),
    onSuccess: (me) => {
      setAppToday(me.today)
      qc.setQueryData(['me'], me)
    },
  })
}

/** Self-service password change. The server signs this browser in again, so the session carries on; `me` is refetched. */
export function useChangePassword() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (body: Schemas['ChangePasswordRequest']) => {
      await unwrap(api.POST('/api/auth/password', { body }))
      return unwrap(api.GET('/api/auth/me'))
    },
    onSuccess: (me) => qc.setQueryData(['me'], me),
  })
}

export function useLogout() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => unwrap(api.POST('/api/auth/logout')),
    onSuccess: () => {
      qc.clear()
      qc.setQueryData(['me'], null)
    },
  })
}
