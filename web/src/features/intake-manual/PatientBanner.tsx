import { User } from 'lucide-react'
import type { ReactNode } from 'react'
import { ageOn, birthFacts, birthNumberDigits } from './birthNumber'

export type BannerPatient = { lastName: string; firstName: string; birthNumber: string }

const missing = <span className="font-normal text-muted">Nezadáno</span>

const years = (n: number) => (n === 1 ? 'rok' : n >= 2 && n <= 4 ? 'roky' : 'let')

function BirthNumberGroups({ value }: { value: string }) {
  const d = birthNumberDigits(value)
  // Separate spans instead of spaces, so a copied number pastes as 861115/6312.
  return (
    <span className="inline-flex gap-[0.3em]">
      <span>{d.slice(0, 2)}</span>
      <span>{d.slice(2, 4)}</span>
      <span>{d.slice(4, 6)}</span>
      <span className="text-muted">/</span>
      <span>{d.slice(6)}</span>
    </span>
  )
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline gap-1.5">
      <dt className="text-caption text-muted">{label}</dt>
      <dd className="m-0 font-medium text-ink tabular-nums">{children}</dd>
    </div>
  )
}

const dateFormat = new Intl.DateTimeFormat('cs-CZ', { day: 'numeric', month: 'numeric', year: 'numeric' })

/**
 * Who the series is for, once the form knows: surname first in capitals, RČ, birth date, age and sex read from the RČ.
 * `badge` sits on the right, e.g. „Nový pacient“ or „Existující · 2 série“.
 */
export function PatientBanner({ patient, badge }: { patient: BannerPatient; badge?: ReactNode }) {
  const last = patient.lastName.trim()
  const first = patient.firstName.trim()
  const hasNumber = /^\d{9,10}$/.test(birthNumberDigits(patient.birthNumber))
  const { birthDate, sex } = birthFacts(patient.birthNumber)
  const age = birthDate ? ageOn(birthDate) : null

  return (
    <div
      role="group"
      aria-label="Pacient"
      className="flex items-center gap-3 border-b border-line bg-subtle px-6 py-3 transition-[opacity,translate] duration-200 ease-out starting:-translate-y-1 starting:opacity-0 motion-reduce:starting:translate-y-0"
    >
      <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-full bg-surface text-ink ring-1 ring-line">
        <User size={18} />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <p className="m-0 min-w-0 truncate text-h3 font-semibold text-ink">
          {last || first ? (
            <>
              {last ? <span className="tracking-[0.02em]">{last.toLocaleUpperCase('cs-CZ')}</span> : missing} {first ? <span className="font-normal">{first}</span> : missing}
            </>
          ) : (
            missing
          )}
        </p>
        <dl className="m-0 flex flex-wrap items-baseline gap-x-5 gap-y-1 text-small">
          <Fact label="RČ">{hasNumber ? <BirthNumberGroups value={patient.birthNumber} /> : missing}</Fact>
          <Fact label={sex === 'female' ? 'Narozena' : sex === 'male' ? 'Narozen' : 'Narozen(a)'}>{birthDate ? dateFormat.format(birthDate) : missing}</Fact>
          <Fact label="Věk">{age != null ? `${age} ${years(age)}` : missing}</Fact>
          <Fact label="Pohlaví">{sex ? (sex === 'female' ? 'žena' : 'muž') : missing}</Fact>
        </dl>
      </div>
      {badge}
    </div>
  )
}
