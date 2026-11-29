import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { $api, api, ApiError, unwrap, type Schemas } from '../../app/api'
import { useHasPermission } from '../../app/auth'
import { P } from '../../app/permissions'
import { Button, buttonClass } from '../../components/ui/Button'
import { ButtonLink } from '../../components/ui/ButtonLink'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogTitle, DialogTrigger } from '../../components/ui/Dialog'
import { cn } from '../../lib/cn'
import { formatDateShort } from '../../ui/format'
import { BlockSkeleton, ErrorNotice } from '../admin/pageKit'
import { pct } from './forecast'

export function RebalanceDialog({ group, from, days }: { group: string; from: string; days: number }) {
  const [open, setOpen] = useState(false)
  const has = useHasPermission()
  const cache = useQueryClient()
  const preview = $api.useQuery('get', '/api/dashboard/machines/rebalance-preview', {
    params: { query: { group, from, days } },
  }, { enabled: open })
  const apply = useMutation({
    mutationFn: (revision: string) => unwrap(api.POST('/api/dashboard/machines/rebalance-apply', { body: { group, from, days, revision } })),
    onSuccess: () => {
      for (const key of ['series', 'history', 'patients', 'notifications', 'outbox']) void cache.invalidateQueries({ queryKey: [key] })
      void cache.invalidateQueries({ queryKey: ['get', '/api/dashboard/machines/forecast'] })
      void cache.invalidateQueries({ queryKey: ['get', '/api/dashboard/machines/rebalance-preview'] })
      void cache.invalidateQueries({ queryKey: ['get', '/api/dashboard/machines/suggestion'] })
    },
    onError: (error) => {
      if (error instanceof ApiError && error.status === 409) void preview.refetch()
    },
  })
  const data = preview.data
  const canEdit = has(P.seriesEdit)
  const canConfirm = canEdit && !!data?.moves.length && !!data.revision && !preview.isFetching && !preview.error
  const changeOpen = (next: boolean) => {
    if (apply.isPending) return
    apply.reset()
    setOpen(next)
  }

  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogTrigger
        className={cn(buttonClass({ variant: 'secondary', size: 'sm' }), 'border-ok bg-ok text-on-strong hover:bg-ok-bg hover:text-ink')}
        aria-label={`Vyrovnat vytížení skupiny ${group}`}
      >
        Vyrovnat vytížení
      </DialogTrigger>
      <DialogContent size="lg" className="z-60 max-h-[calc(100dvh-8rem)]">
        <DialogTitle>Návrh vyrovnání · {group}</DialogTitle>
        <DialogDescription>
          {canEdit ? 'Potvrzením uložíte přiřazení přístrojů pro všechny navržené kurzy. ' : 'Náhled přesunů nenaplánovaných kurzů. '}
          Termíny zahájení a objednávky v ARIA zůstávají v rozpisu.
        </DialogDescription>
        {apply.data ? (
          <p role="status" className="mt-5 rounded-md bg-ok-bg p-3">Přesuny uloženy. Počet přesunutých kurzů: {apply.data.applied}.</p>
        ) : (
          <div className="mt-5 space-y-3">
            {apply.error && <ErrorNotice error={apply.error} />}
            {preview.isFetching ? <BlockSkeleton className="h-24" label="Počítám návrh…" /> : preview.error ? <ErrorNotice error={preview.error} /> : data && <Preview data={data} />}
          </div>
        )}
        <DialogFooter className="sticky -bottom-6 border-t border-line bg-surface py-3">
          <DialogClose className={buttonClass({ variant: 'secondary' })} disabled={apply.isPending}>Zavřít</DialogClose>
          {!apply.data && canConfirm && (
            <Button
              disabled={apply.isPending}
              onClick={() => apply.mutateAsync(data.revision).catch(() => undefined)}
              data-agent-confirm={`Uloží přesuny ${data.moves.length} kurzů ve skupině ${group}.`}
            >
              {apply.isPending ? 'Ukládám přesuny…' : 'Potvrdit přesuny'}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

const row = 'border-b border-line text-left [&>*]:px-2 [&>*]:py-2'

function Preview({ data }: { data: Schemas['MachineRebalanceDto'] }) {
  return (
    <div className="space-y-5 text-small">
      <table aria-label="Nejvyšší denní vytížení" className="w-full tabular-nums">
        <caption className="pb-1 text-left font-semibold">Nejvyšší denní vytížení</caption>
        <thead><tr className={row}><th scope="col">Přístroj</th><th scope="col">Před</th><th scope="col">Po</th></tr></thead>
        <tbody>
          {data.loads.map((load) => (
            <tr key={load.machine} className={row}><th scope="row">{load.machine}</th><td>{pct(load.beforePeak)}</td><td>{pct(load.afterPeak)}</td></tr>
          ))}
        </tbody>
      </table>
      {data.moves.length === 0 ? (
        <p className="rounded-md bg-subtle p-3" role="status">
          {data.eligibleCourses === 0 ? 'V tomto období nejsou žádné kurzy vhodné k přesunu.' : 'Žádný z možných přesunů nezlepší vytížení skupiny.'}
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table aria-label="Navržené přesuny" className="w-full">
            <caption className="pb-1 text-left font-semibold">Navržené přesuny ({data.moves.length})</caption>
            <thead><tr className={row}><th scope="col">Kurz</th><th scope="col">Zahájení</th><th scope="col">Z přístroje</th><th scope="col">Na přístroj</th></tr></thead>
            <tbody>
              {data.moves.map((move) => (
                <tr key={`${move.seriesId}-${move.courseCode}`} className={row}>
                  <th scope="row"><ButtonLink variant="text" to="/series/$id" params={{ id: String(move.seriesId) }} aria-label={`Otevřít kurz ${move.courseCode} v sérii ${move.seriesId}`}>{move.courseCode} · série #{move.seriesId}</ButtonLink></th>
                  <td>{formatDateShort(move.startDate)}</td><td>{move.from}</td><td>{move.to}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {data.moves.length > 0 && (
        <div className="overflow-x-auto">
          <table aria-label="Změny denního vytížení" className="w-full tabular-nums">
            <caption className="pb-1 text-left font-semibold">Změny denního vytížení</caption>
            <thead><tr className={row}><th scope="col">Datum</th><th scope="col">Přístroj</th><th scope="col">Před</th><th scope="col">Po</th></tr></thead>
            <tbody>
              {data.days.flatMap((day, i) => data.loads.filter((load) => load.before[i] !== load.after[i]).map((load) => (
                <tr key={`${load.machine}-${day}`} className={row}>
                  <td>{formatDateShort(day)}</td><th scope="row">{load.machine}</th><td>{pct(load.before[i])}</td><td>{pct(load.after[i])}</td>
                </tr>
              )))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
