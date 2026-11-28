import { Pill } from '../../components/ui/Pill'
import type { SeriesListItem } from '../series/queries'

/** The courses under a row („Rozbalit kurzy“), as the Access subform listed them. */
export function SeriesCourses({ s }: { s: SeriesListItem }) {
  if (s.courses.length === 0) return <span className="text-small text-muted">Série {s.legacyCode ?? s.code} nemá kurz.</span>
  return (
    <table className="border-separate border-spacing-0 text-caption">
      <thead>
        <tr>
          {['Kurz', 'Lokalita', 'Technika', 'Přístroj', 'Naplánováno', 'Ověřeno'].map((h) => (
            <th key={h} className="px-2 py-1 text-left text-label font-semibold text-muted uppercase">
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {s.courses.map((c) => (
          <tr key={c.id}>
            <td className="px-2 py-1 font-semibold tabular-nums">{c.legacyCode ?? c.code}</td>
            <td className="px-2 py-1">{c.siteName}</td>
            <td className="px-2 py-1">{c.techniqueName}</td>
            <td className="px-2 py-1">{c.machineName}</td>
            <td className="px-2 py-1">{c.isPlanned ? <Pill tone="ok">Ano</Pill> : <span className="text-muted">ne</span>}</td>
            <td className="px-2 py-1">{c.isVerified ? <Pill tone="ok">Ano</Pill> : <span className="text-muted">ne</span>}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}
