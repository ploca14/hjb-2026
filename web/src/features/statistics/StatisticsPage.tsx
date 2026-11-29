import { SegmentedControl } from '../../components/ui/SegmentedControl'
import { useUrlState } from '../../lib/useUrlState'
import { CourseStatistics, PlanStatistics } from './AccessViews'
import { CurrentState } from './CurrentState'
import { DIMENSION_PARAMS, dimensionOf, PODLE_PARAMS, viewOf, VIEWS, type Podle, type View } from './statistics'

const YEAR_PARAMS = ['', 'vse', ...Array.from({ length: 41 }, (_, i) => String(2000 + i))]

/**
 * Statistiky (the legacy app's „Statistika přístrojů, lokalit, fyziků a lékařů“ and „Plány – statistika“). Přístroje,
 * Lokality and Plány count archived series by their simulation date, like Access; Aktuální stav counts every series.
 * Everything lives in the URL: `?podle=pristroje|lokality|fyzici|lekari|stav`, `&rok=2026|vse`, `&obdobi=rok`, `&dle=`.
 */
export function StatisticsPage() {
  const [podle, setPodle] = useUrlState<Podle>('podle', 'pristroje', PODLE_PARAMS)
  const [rok, setRok] = useUrlState<string>('rok', '', YEAR_PARAMS)
  const [period, setPeriod] = useUrlState<'mesic' | 'rok'>('obdobi', 'mesic', ['mesic', 'rok'])
  const [dle, setDle] = useUrlState<string>('dle', '', ['', ...DIMENSION_PARAMS])
  const view = viewOf(podle)
  const people = podle === 'lekari' ? 'lekari' : 'fyzici'

  const switcher = (
    <div className="-m-1 mb-3 max-w-[calc(100%+0.5rem)] overflow-x-auto p-1 [scrollbar-width:none]">
      <SegmentedControl
        label="Statistika"
        options={VIEWS}
        value={view}
        onValueChange={(v: View) => setPodle(v === 'plany' ? people : v)}
        track="surface"
        tone="strong"
      />
    </div>
  )

  if (view === 'plany')
    return (
      <PlanStatistics
        people={people}
        setPeople={setPodle}
        period={period}
        setPeriod={setPeriod}
        rok={rok}
        setRok={setRok}
        switcher={switcher}
      />
    )
  if (view === 'stav')
    return <CurrentState dimension={dimensionOf(dle || (podle === 'techniky' ? 'techniky' : 'pristroje'))} setDimension={setDle} switcher={switcher} />
  return <CourseStatistics by={view === 'lokality' ? 'Site' : 'Machine'} rok={rok} setRok={setRok} switcher={switcher} />
}
