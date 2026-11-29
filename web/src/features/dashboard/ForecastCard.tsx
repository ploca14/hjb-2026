import { AlertTriangle, CalendarClock } from 'lucide-react'
import { useHasPermission } from '../../app/auth'
import { P } from '../../app/permissions'
import { ChartCard } from '../../components/charts/ChartCard'
import { Pill } from '../../components/ui/Pill'
import { cn } from '../../lib/cn'
import { formatDateShort } from '../../ui/format'
import { BlockSkeleton, EmptyState, ErrorNotice } from '../admin/pageKit'
import { dayShort, num } from './data'
import { BUSY, CATEGORY_LABEL, FULL, groupColor, pct, shiftText, useForecast, type Forecast, type ForecastCell, type ForecastGroup } from './forecast'
import { RebalanceDialog } from './RebalanceDialog'

/**
 * „Výhled vytížení“: expected machine minutes per machine for the next working days as % of the machine's shift, per
 * group of equivalent machines, with how evenly each group is used and the days over the new-patient limit. Booked
 * days come straight from the activity export; after a machine's last booked day the numbers are an estimate.
 */
export function ForecastCard() {
  const { data, error, isLoading, isFetching } = useForecast()
  if (error) return <ErrorNotice error={error} />
  if (isLoading || !data) return <BlockSkeleton className="h-[28rem]" />
  const empty = data.cells.every((c) => !c.hasData || c.minutes === 0)
  return (
    <ChartCard
      title="Výhled vytížení přístrojů"
      subtitle={`Strojový čas v % směny · ${dayShort(data.from)} – ${dayShort(data.to)} · pracovní dny · po skupinách zaměnitelných přístrojů`}
      hintLabel="Výhled vytížení přístrojů"
      hint={<ForecastHint data={data} />}
      stale={isFetching}
    >
      {empty ? (
        <EmptyState icon={CalendarClock} title="Bez výhledu" hint="Export aktivit nemá pro tato data žádné objednané pacienty." />
      ) : (
        <>
          <NewPatientWarning data={data} />
          <ForecastTable data={data} />
          <p className="m-0 mt-2 text-caption text-muted">
            Do {data.bookedUntil ? formatDateShort(data.bookedUntil) : '–'} objednávky z exportu, dál odhad. Stav ke{' '}
            {formatDateShort(data.asOf)} Číslo v rohu buňky = počet nových pacientů ten den, když je nad limitem přístroje (náročný den).
          </p>
        </>
      )}
    </ChartCard>
  )
}

/**
 * Above the table: the days over a machine's new-patient cap (a soft cap: possible, but a hard day for the team),
 * so they are seen without scanning every cell. Nothing when no day is over.
 */
function NewPatientWarning({ data }: { data: Forecast }) {
  const hard = data.cells.filter((c) => c.hasData && c.isChallenging)
  if (hard.length === 0) return null
  const limits = [...new Set(hard.map((c) => c.newPatientLimit))]
  return (
    <div role="status" className="mb-3 flex items-start gap-2.5 rounded-md bg-warn-bg px-3 py-2.5 text-small text-ink">
      <AlertTriangle aria-hidden size={18} className="mt-px shrink-0 text-warn" />
      <p className="m-0">
        <span className="font-semibold">
          {hard.length === 1 ? 'Náročný den' : `Náročné dny (${hard.length})`}: víc nových pacientů, než přístroj zvládne
          {limits.length === 1 ? ` (limit ${limits[0]} denně)` : ''}.
        </span>{' '}
        {hard
          .toSorted((a, b) => a.day.localeCompare(b.day) || a.machine.localeCompare(b.machine))
          .map((c) => `${c.machine} ${dayShort(c.day)} (${num(c.newPatients)}${limits.length > 1 ? `/${c.newPatientLimit}` : ''})`)
          .join(', ')}
        . Nové pacienty zvažte rozložit na jiné dny nebo přístroje ve skupině.
      </p>
    </div>
  )
}

function GroupPill({ g }: { g: ForecastGroup }) {
  if (!g.mostLoaded) return null
  return (
    <Pill
      tone={g.isBalanced ? 'ok' : 'warn'}
      hint={`Rozdíl průměrného vytížení nejvytíženějšího a nejméně vytíženého přístroje skupiny. Do ${Math.round(g.threshold * 100)} procentních bodů je skupina vyrovnaná.`}
    >
      {g.isBalanced ? `Vyrovnaná · ${Math.round(g.spread * 100)} p. b.` : `Nerovnoměrná · ${Math.round(g.spread * 100)} p. b.`}
    </Pill>
  )
}

/** Who carries the most in the group and who has room. */
function groupLine(g: ForecastGroup) {
  if (!g.mostLoaded || !g.leastLoaded) return null
  const most = g.loads.find((l) => l.machine === g.mostLoaded)
  const least = g.loads.find((l) => l.machine === g.leastLoaded)
  if (!most || !least) return null
  return `Nejvytíženější ${most.machine} (${pct(most.averageUtilisation)}), nejvíc místa ${least.machine} (${pct(least.averageUtilisation)})${
    g.isBalanced ? '' : ' – nové kurzy plánujte přednostně sem'
  }.`
}

const tone = (c: ForecastCell) =>
  c.utilisation >= FULL ? 'bg-warn-bg text-warn font-semibold' : c.utilisation >= BUSY ? 'bg-caution-bg text-ink' : 'text-ink'

function ForecastTable({ data }: { data: Forecast }) {
  const has = useHasPermission()
  const byKey = new Map(data.cells.map((c) => [`${c.machine}|${c.day}`, c]))
  const setup = new Map(data.machines.map((m) => [m.machine, m]))
  const estimated = (d: string) => data.cells.some((c) => c.day === d && c.isEstimate && c.hasData)
  const firstEstimate = data.days.findIndex(estimated)
  const bookedDays = firstEstimate < 0 ? data.days.length : firstEstimate
  const cols = data.days.length + 2
  const edge = (i: number) => i === firstEstimate && 'border-l border-dashed border-line-strong'
  return (
    <div className="-m-1 overflow-x-auto p-1">
      <table className="w-full min-w-[52rem] border-collapse text-right tabular-nums">
        <caption className="sr-only">
          Očekávané vytížení přístrojů v procentech směny po skupinách, {dayShort(data.from)} až {dayShort(data.to)}
        </caption>
        <thead>
          {/* one row naming the two parts: booked in the export, then the estimate */}
          <tr>
            <td />
            {bookedDays > 0 && (
              <th scope="colgroup" colSpan={bookedDays} className="pb-1 text-center text-caption font-medium text-ink-2">
                Objednáno v exportu
              </th>
            )}
            {bookedDays < data.days.length && (
              <th
                scope="colgroup"
                colSpan={data.days.length - bookedDays}
                className="border-l border-dashed border-line-strong pb-1 text-center text-caption font-medium text-ink-2"
              >
                Odhad
              </th>
            )}
            <td />
          </tr>
          <tr className="border-b border-line">
            <th scope="col" className="pb-2 text-left text-label font-medium text-muted uppercase">
              Přístroj
            </th>
            {data.days.map((d, i) => (
              <th key={d} scope="col" className={cn('px-1 pb-2 text-caption font-normal whitespace-nowrap text-ink-2', edge(i))}>
                <span className="block text-muted">{dayShort(d).split(' ')[0]}</span>
                <span className="block">{formatDateShort(d)}</span>
              </th>
            ))}
            <th scope="col" className="pb-2 pl-3 text-label font-medium text-muted uppercase">
              Průměr
            </th>
          </tr>
        </thead>
        {data.groups.map((g) => (
          <tbody key={g.name}>
            <tr>
              <th scope="colgroup" colSpan={cols} className="pt-4 pb-1.5 text-left font-normal">
                <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="inline-flex items-center gap-2 text-small font-semibold text-ink">
                    <span aria-hidden className="size-3 shrink-0 rounded-full" style={{ background: groupColor(g.index) }} />
                    Skupina {g.name}
                  </span>
                  {g.machines.length > 1 && has(P.seriesRead) && <RebalanceDialog group={g.name} from={data.from} days={data.days.length} />}
                  <GroupPill g={g} />
                  {groupLine(g) && <span className="text-small text-ink-2">{groupLine(g)}</span>}
                </span>
              </th>
            </tr>
            {g.machines.map((m) => {
              const s = setup.get(m)
              const load = g.loads.find((l) => l.machine === m)
              const room = m === g.leastLoaded && !g.isBalanced
              const top = m === g.mostLoaded && !g.isBalanced
              const hasData = !!s?.hasData && (s?.shiftMinutes ?? 0) > 0
              return (
                <tr key={m} className="border-b border-line">
                  <th
                    scope="row"
                    className="py-1.5 pr-2 pl-3 text-left font-normal whitespace-nowrap"
                    style={{ boxShadow: `inset 4px 0 0 ${groupColor(g.index)}` }}
                  >
                    <span className="block text-small font-medium text-ink">{m}</span>
                    <span className="block text-caption text-muted">
                      {s?.matchedBy === 'None' && s.hasData ? 'nespárováno s číselníkem' : s ? shiftText(s) : ''}
                    </span>
                  </th>
                  {hasData ? (
                    data.days.map((d, i) => {
                      const c = byKey.get(`${m}|${d}`)
                      if (!c) return <td key={d} />
                      return (
                        <td
                          key={d}
                          title={`${m}, ${dayShort(d)}: ${num(c.minutes)} z ${num(c.shiftMinutes)} min směny, ${num(c.patients)} pacientů, nových ${num(c.newPatients)} (zvládne ${c.newPatientLimit})${c.isEstimate ? ' · odhad' : ' · objednáno'}`}
                          className={cn('px-0.5 py-1', edge(i))}
                        >
                          <span
                            className={cn(
                              'relative block rounded-sm px-1 py-1 text-small',
                              tone(c),
                              c.isEstimate && c.utilisation < BUSY && 'text-ink-2',
                              c.isChallenging && 'ring-1 ring-warn ring-inset',
                            )}
                          >
                            {pct(c.utilisation)}
                            {c.isChallenging && (
                              <span
                                aria-label={`náročný den: ${num(c.newPatients)} nových pacientů, limit ${c.newPatientLimit}`}
                                className="absolute -top-1.5 -right-1 grid h-4 min-w-4 place-items-center rounded-full bg-warn px-1 text-[0.625rem] leading-none font-semibold text-on-strong"
                              >
                                {num(c.newPatients)}
                              </span>
                            )}
                          </span>
                        </td>
                      )
                    })
                  ) : (
                    <td colSpan={data.days.length} className="py-1.5 text-center text-caption text-muted">
                      Bez dat – přístroj v exportu aktivit není
                    </td>
                  )}
                  <td className="py-1.5 pl-3 text-small whitespace-nowrap">
                    {hasData ? (
                      <>
                        <span className={cn('font-semibold', top ? 'text-warn' : 'text-ink')}>{pct(load?.averageUtilisation)}</span>
                        {room && <span className="ml-1 text-caption text-ok">nejvíc místa</span>}
                      </>
                    ) : (
                      <span className="text-muted">–</span>
                    )}
                  </td>
                </tr>
              )
            })}
          </tbody>
        ))}
      </table>
    </div>
  )
}

function ForecastHint({ data }: { data: Forecast }) {
  const a = data.assumptions
  const b = a.backtest
  const top = a.activityMinutes.slice(0, 4).map((x) => `${x.activity.replace(/^\d+_\s?/, '')} ${num(x.minutes)} min`)
  const segments = a.segments
    .filter((s) => s.patients >= 5)
    .map((s) => `${CATEGORY_LABEL[s.category] ?? s.category} ~${s.courseDays} dní`)
  const error = a.method === 'Segmented' ? b.segmentedError : b.pooledError
  const byName = data.machines.filter((m) => m.matchedBy === 'Name').map((m) => m.machine)
  const unmatched = data.machines.filter((m) => m.matchedBy === 'None' && m.hasData).map((m) => m.machine)
  return (
    <>
      Buňka = očekávaný strojový čas ÷ směna přístroje. Strojový čas = sezení podle typu aktivity (medián z exportu: {top.join(', ')})
      + {num(a.changeoverMinutes)} min výměna pacienta. Směny jsou{' '}
      {data.machines.some((m) => m.shiftSource === 'Config') ? 'z nastavení' : 'odhad z exportu (první a poslední ozařování dne)'}. Do
      posledního objednaného dne jsou to objednávky. Potom odhad: pacienti postupně končí léčbu podle své skupiny ({segments.join(', ')}) a
      přibývají naše kurzy s přístrojem, které začnou později ({a.pipelineCourses}). Pacienti, kteří ještě nemají kurz, v odhadu nejsou.
      {error != null &&
        ` Přesnost ověřená na posledních ${b.days} dnech exportu: ±${num(error)} pacienta na přístroj a den (z průměrně ${num(b.meanActual)}).`}{' '}
      Nový pacient = {a.newPatientActivities.join(', ')}; limit nových pacientů na přístroj a den je měkký – víc jde, ale je to náročný den
      (číslo v rohu buňky). Žlutě od 90 %, červeně od 100 %.
      Přístroje z exportu se párují s číselníkem podle externího ID (Správa → Číselníky), bez něj podle názvu
      {byName.length > 0 && ` (podle názvu: ${byName.join(', ')})`}
      {unmatched.length > 0 && `; nespárováno: ${unmatched.join(', ')}`}.
    </>
  )
}
