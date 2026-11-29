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

/**
 * Where a user lands after login, first match wins: staff who work assigned steps (step.complete, not users.manage) open
 * their work list; whoever sees the dashboard (admin, a future lead role) opens Provoz; everybody else the series overview.
 */
export function landingPath(me: Me): '/' | '/my/tasks' | '/dashboard' {
  const has = (p: string) => me.permissions.includes(p)
  if (has(P.stepComplete) && !has(P.usersManage)) return '/my/tasks'
  if (has(P.dashboardRead)) return '/dashboard'
  return '/'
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
