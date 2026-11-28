import { useState } from 'react'
import { $api, type Schemas } from '../../app/api'
import { buttonClass } from '../../components/ui/Button'
import { ButtonLink } from '../../components/ui/ButtonLink'
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from '../../components/ui/Dialog'
import { cn } from '../../lib/cn'
import { formatDateShort } from '../../ui/format'
import { BlockSkeleton, ErrorNotice } from '../admin/pageKit'
import { pct } from './forecast'

export function RebalanceDialog({ group, from, days }: { group: string; from: string; days: number }) {
  const [open, setOpen] = useState(false)
  const { data, error, isFetching } = $api.useQuery('get', '/api/dashboard/machines/rebalance-preview', {
    params: { query: { group, from, days } },
  }, { enabled: open })

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        className={cn(buttonClass({ variant: 'secondary', size: 'sm' }), 'border-ok bg-ok text-on-strong hover:bg-ok-bg hover:text-ink')}
        aria-label={`Vyrovnat vytížení skupiny ${group}`}
      >
        Vyrovnat vytížení
      </DialogTrigger>
      <DialogContent size="lg" className="z-60">
        <DialogTitle>Návrh vyrovnání · {group}</DialogTitle>
        <DialogDescription>Náhled přesunů nenaplánovaných kurzů se stejným datem zahájení. Objednávky v ARIA zůstávají v rozpisu.</DialogDescription>
        <div className="mt-5">
          {isFetching ? <BlockSkeleton className="h-24" label="Počítám návrh…" /> : error ? <ErrorNotice error={error} /> : data && <Preview data={data} />}
        </div>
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
