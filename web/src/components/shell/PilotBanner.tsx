import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Database, RefreshCw } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { usePilotStatus } from '../../app/pilot'
import { api, unwrap } from '../../app/api'
import { useHasPermission } from '../../app/auth'
import { P } from '../../app/permissions'
import { Button } from '../ui/Button'

function syncTime(value: string) {
  const date = new Date(value)
  const localDay = new Intl.DateTimeFormat('cs-CZ', { dateStyle: 'medium', timeZone: 'Europe/Prague' })
  const clock = new Intl.DateTimeFormat('cs-CZ', { timeStyle: 'short', timeZone: 'Europe/Prague' })
  const day = localDay.format(date) === localDay.format(new Date()) ? 'dnes' : localDay.format(date)
  return `${day} v ${clock.format(date)}`
}

export function PilotBanner() {
  const { data: pilot } = usePilotStatus()
  const manage = useHasPermission()(P.dataIssuesManage)
  const qc = useQueryClient()
  const lastSync = useRef(pilot?.lastSync)
  useEffect(() => {
    if (pilot?.lastSync && pilot.lastSync !== lastSync.current) {
      lastSync.current = pilot.lastSync
      void qc.invalidateQueries({ predicate: (query) => query.queryKey[0] !== 'pilot-status' })
    }
  }, [pilot?.lastSync, qc])

  const sync = useMutation({
    mutationFn: () => unwrap(api.POST('/api/pilot/sync')),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['pilot-status'] }),
  })
  if (!pilot?.isMirror) return null
  return (
    <div className="mb-4 rounded-md border border-line bg-warn-bg px-4 py-3 text-ink">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="m-0 flex items-center gap-2 text-small" role="status">
          <Database size={16} className="shrink-0" aria-hidden />
          <span>
            <strong>Pilotní provoz</strong>: data se přebírají z Accessu
            {pilot.lastSync ? `, poslední načtení ${syncTime(pilot.lastSync)}.` : '. Čekáme na první načtení.'}
          </span>
        </p>
        {manage && (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            icon={RefreshCw}
            disabled={sync.isPending}
            onClick={() => sync.mutate()}
            data-agent-confirm="Načte aktuální údaje ze souboru Accessu."
          >
            Načíst z Accessu teď
          </Button>
        )}
      </div>
      {sync.error && <p className="mb-0 mt-2 text-small" role="alert">{sync.error.message}</p>}
      {sync.isSuccess && <p className="mb-0 mt-2 text-small" role="status">Načtení z Accessu je hotové.</p>}
    </div>
  )
}
