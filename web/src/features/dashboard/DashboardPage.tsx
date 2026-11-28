import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { api, unwrap, type Schemas } from '../../app/api'
import { Button } from '../../ui/Button'
import { Chip } from '../../ui/Chip'
import { formatDate } from '../../ui/format'
import { PageHeader } from '../../ui/PageHeader'
import { ErrorBox, Loading } from '../../ui/States'

const weekday = ['ne', 'po', 'út', 'st', 'čt', 'pá', 'so']
const shift = (iso: string, n: number) => {
  const d = new Date(iso + 'T00:00:00Z')
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}
const cellValue = (cell: Schemas['MachineDayCellDto'] | undefined, code: string): number | undefined => {
  if (!cell) return undefined
  const rec = cell as unknown as Record<string, unknown>
  const v = rec[code] ?? rec[code.charAt(0).toLowerCase() + code.slice(1)]
  return typeof v === 'number' ? v : undefined
}

/** Machines LU1–LU5 × days (centre ± 2) from PatientActivity; one indicator at a time. */
export function DashboardPage() {
  const [date, setDate] = useState<string | undefined>()
  const [metric, setMetric] = useState<string | null>(null)
  const { data, isLoading, error, isFetching } = useQuery({
    queryKey: ['dashboard', date],
    queryFn: () => unwrap(api.GET('/api/dashboard/machines', { params: { query: { date } } })),
  })
  const m = data?.metrics.find((x) => x.code === metric) ?? data?.metrics[0]
  const max = data && m ? Math.max(1, ...data.cells.map((c) => cellValue(c, m.code) ?? 0)) : 1

  return (
    <div>
      <PageHeader
        title="Provoz LU1–LU5"
        subtitle={data ? `Středový den ${formatDate(data.date)}${isFetching ? ' · načítám…' : ''}` : undefined}
        actions={
          data && (
            <>
              <Button variant="secondary" className="px-3 py-1.5" onClick={() => setDate(shift(data.date, -1))}>
                ← Den
              </Button>
              <Button variant="secondary" className="px-3 py-1.5" onClick={() => setDate(undefined)}>
                Dnes
              </Button>
              <Button variant="secondary" className="px-3 py-1.5" onClick={() => setDate(shift(data.date, 1))}>
                Den →
              </Button>
            </>
          )
        }
      />
      {error && <ErrorBox error={error} />}
      {isLoading && <Loading />}
      {data && m && (
        <>
          <div className="mb-3 flex flex-wrap gap-1.5" role="radiogroup" aria-label="Ukazatel">
            {data.metrics.map((x) => (
              <Chip key={x.code} active={x.code === m.code} onClick={() => setMetric(x.code)}>
                {x.displayName}
              </Chip>
            ))}
          </div>
          <div className="overflow-x-auto rounded-lg border border-line bg-white">
            <table className="w-full min-w-[32rem] text-sm">
              <thead>
                <tr className="border-b border-line bg-canvas">
                  <th className="px-3 py-2 text-left text-xs uppercase tracking-wide text-muted">Přístroj</th>
                  {data.days.map((d) => (
                    <th key={d} className={`px-2 py-2 text-center ${d === data.date ? 'bg-action/10 text-action-dark' : ''}`}>
                      <div className="text-xs font-normal text-muted">{weekday[new Date(d + 'T00:00:00Z').getUTCDay()]}</div>
                      {formatDate(d).replace(/ \d{4}$/, '')}
                    </th>
                  ))}
                  <th className="px-3 py-2 text-right text-xs uppercase tracking-wide text-muted">Celkem</th>
                </tr>
              </thead>
              <tbody>
                {data.machines.map((machine) => {
                  const values = data.days.map((d) => cellValue(data.cells.find((c) => c.machine === machine && c.day === d), m.code))
                  const total = values.reduce<number>((a, b) => a + (b ?? 0), 0)
                  return (
                    <tr key={machine} className="border-b border-line last:border-b-0">
                      <th className="px-3 py-2 text-left font-bold">{machine}</th>
                      {values.map((v, i) => (
                        <td key={i} className={`px-2 py-2 text-center ${data.days[i] === data.date ? 'bg-action/5' : ''}`}>
                          {v === undefined ? (
                            <span className="text-muted">–</span>
                          ) : (
                            <div className="flex flex-col items-center gap-1">
                              <span className={`text-lg font-bold tabular-nums ${v === 0 ? 'text-muted' : ''}`}>{v.toLocaleString('cs-CZ')}</span>
                              <span className="h-1.5 w-full max-w-16 overflow-hidden rounded bg-canvas">
                                <span className="block h-full rounded bg-sky" style={{ width: `${(v / max) * 100}%` }} />
                              </span>
                            </div>
                          )}
                        </td>
                      ))}
                      <td className="px-3 py-2 text-right font-bold tabular-nums">{total.toLocaleString('cs-CZ', { maximumFractionDigits: 1 })}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-xs text-muted">
            Ukazatel: {m.displayName} ({m.unit}). Zdroj: PatientActivity z ARIA.
          </p>
        </>
      )}
    </div>
  )
}
