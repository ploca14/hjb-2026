import { Plus } from 'lucide-react'
import { useState } from 'react'
import { useHasPermission } from '../../app/auth'
import { P } from '../../app/permissions'
import { Button } from '../../components/ui/Button'
import { Pill } from '../../components/ui/Pill'
import { AddCourseForm } from '../detail/CoursesSection'
import type { SeriesListItem } from '../series/queries'

/** The courses under a row („Rozbalit kurzy“), as the Access subform listed them, and „Přidat kurz“ as in the detail. */
export function SeriesCourses({ s }: { s: SeriesListItem }) {
  const has = useHasPermission()
  const [adding, setAdding] = useState(false)
  const canAdd = has(P.seriesEdit)
  return (
    <div className="flex flex-col gap-2">
      {s.courses.length === 0 ? (
        <span className="px-2 py-1 text-small text-muted">Série {s.legacyCode ?? s.code} nemá kurz.</span>
      ) : (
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
      )}
      {canAdd &&
        (adding ? (
          <AddCourseForm s={s} onDone={() => setAdding(false)} />
        ) : (
          <div>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              icon={Plus}
              aria-label={`Přidat kurz k sérii ${s.code} (${s.lastName})`}
              onClick={() => setAdding(true)}
            >
              Přidat kurz
            </Button>
          </div>
        ))}
    </div>
  )
}
