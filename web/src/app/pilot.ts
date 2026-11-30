import { useQuery } from '@tanstack/react-query'
import { api, unwrap } from './api'
import { useHasPermission } from './auth'
import { P } from './permissions'

export function usePilotStatus() {
  const canRead = useHasPermission()(P.seriesRead)
  return useQuery({
    queryKey: ['pilot-status'],
    queryFn: () => unwrap(api.GET('/api/pilot/status')),
    enabled: canRead,
    refetchInterval: 15_000,
    staleTime: 10_000,
  })
}
