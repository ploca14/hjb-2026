import { Checkbox, CheckboxIndicator } from '@ui-sdk/react/checkbox'
import { useForm, useStore } from '@tanstack/react-form'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useCanGoBack, useNavigate, useRouter } from '@tanstack/react-router'
import { Check, UserCheck } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { api, unwrap } from '../../app/api'
import { PageHeader } from '../../components/shell/PageHeader'
import { Button } from '../../components/ui/Button'
import { DateField, Field, FieldDescription, FieldError, FieldLabel, TextArea, TextInput } from '../../components/ui/Field'
import { SegmentedControl } from '../../components/ui/SegmentedControl'
import { Select, type SelectOption } from '../../components/ui/Select'
import { toast } from '../../components/ui/toast'
import { cn } from '../../lib/cn'
import { useLookups } from '../series/queries'
import { birthNumberDigits, checkBirthNumber, formatBirthNumber } from './birthNumber'
import { patientLabel, seriesCount, type Patient } from './format'
import { PatientPicker } from './PatientPicker'
import { mapProblem, type SaveStage } from './problems'
import { blank, emptyValues, newSeriesSchema, toId, type NewSeriesField, type NewSeriesValues, type PatientMode } from './schema'

type FieldErrors = Partial<Record<NewSeriesField, string>>

const firstMessage = (errors: unknown[]) => {
  const e = errors[0]
  if (!e) return undefined
  return typeof e === 'string' ? e : (e as { message?: string }).message
}

const modeOptions: SelectOption<PatientMode>[] = [
  { value: 'existing', label: 'Existující pacient' },
  { value: 'new', label: 'Nový pacient' },
]

function Section({ id, title, description, children }: { id: string; title: string; description?: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="rounded-lg border border-line bg-surface p-5 shadow-card sm:p-6">
      <header className="mb-4">
        <h2 id={id} className="m-0 text-h3 font-semibold text-ink">
          {title}
        </h2>
        {description && <p className="m-0 mt-0.5 text-small text-muted">{description}</p>}
      </header>
      {children}
    </section>
  )
}

function FormField({
  label,
  description,
  error,
  className,
  children,
}: {
  label: string
  description?: ReactNode
  error?: string
  className?: string
  children: ReactNode
}) {
  return (
    <Field invalid={!!error} className={className}>
      <FieldLabel>{label}</FieldLabel>
      {children}
      {description && <FieldDescription>{description}</FieldDescription>}
      {error && <FieldError match>{error}</FieldError>}
    </Field>
  )
}

function useExistingPatient(digits: string | null) {
  return useQuery({
    queryKey: ['patients', 'byBirthNumber', digits],
    enabled: !!digits,
    staleTime: 30_000,
    queryFn: async () => {
      const list = await unwrap(api.GET('/api/patients', { params: { query: { search: digits! } } }))
      return list.find((p) => p.birthNumber === digits) ?? null
    },
  })
}

export function NewSeriesPage() {
  const navigate = useNavigate()
  const router = useRouter()
  const canGoBack = useCanGoBack()
  const qc = useQueryClient()
  const { data: lookups } = useLookups()
  const [selectedPatient, setSelectedPatient] = useState<Patient | null>(null)
  const [serverErrors, setServerErrors] = useState<FieldErrors>({})
  const [formError, setFormError] = useState<string | null>(null)

  const form = useForm({
    defaultValues: emptyValues,
    validators: { onChange: newSeriesSchema },
    onSubmit: ({ value }) => save(value),
  })

  const submissionAttempts = useStore(form.store, (s) => s.submissionAttempts)
  const mode = useStore(form.store, (s) => s.values.mode)
  const addCourse = useStore(form.store, (s) => s.values.addCourse)
  const birthNumber = useStore(form.store, (s) => s.values.birthNumber)
  const techniqueId = useStore(form.store, (s) => s.values.techniqueId)

  const rc = birthNumber.trim() ? checkBirthNumber(birthNumber) : null
  const existing = useExistingPatient(mode === 'new' && rc?.ok ? rc.digits : null)

  const errorFor = (name: NewSeriesField, meta: { errors: unknown[]; isBlurred: boolean }) =>
    serverErrors[name] ?? (meta.isBlurred || submissionAttempts > 0 ? firstMessage(meta.errors) : undefined)

  const clearServerError = (name: NewSeriesField) =>
    setServerErrors((prev) => {
      if (!(name in prev)) return prev
      const next = { ...prev }
      delete next[name]
      return next
    })

  const pickPatient = (p: Patient) => {
    setSelectedPatient(p)
    form.setFieldValue('mode', 'existing')
    form.setFieldValue('patientId', String(p.id))
    clearServerError('birthNumber')
  }

  const fail = (error: unknown, status: number, stage: SaveStage, prefix = '') => {
    const mapped = mapProblem(error, status, stage)
    setServerErrors(mapped.fields)
    setFormError(mapped.form ? prefix + mapped.form : prefix ? prefix + 'Zkontrolujte zvýrazněná pole.' : null)
  }

  async function save(v: NewSeriesValues) {
    setServerErrors({})
    setFormError(null)
    try {
      let patientId = toId(v.patientId)
      let createdPatient = false
      if (v.mode === 'new') {
        const res = await api.POST('/api/patients', {
          body: { birthNumber: birthNumberDigits(v.birthNumber), lastName: v.lastName.trim(), firstName: v.firstName.trim() },
        })
        if (!res.data) return fail(res.error, res.response.status, 'patient')
        patientId = res.data.id
        createdPatient = true
        pickPatient(res.data)
        void qc.invalidateQueries({ queryKey: ['patients'] })
      }

      const series = await api.POST('/api/patients/{id}/series', {
        params: { path: { id: patientId! } },
        body: {
          number: v.number.trim() ? Number(v.number) : null,
          ctSimulationDate: v.ctSimulationDate,
          contouringDate: v.contouringDate,
          startDate: v.startDate,
          note: blank(v.note),
        },
      })
      if (!series.data)
        return fail(series.error, series.response.status, 'series', createdPatient ? 'Pacient byl založen, ale sérii se nepodařilo uložit. ' : '')

      let detail = series.data
      let courseFailure: string | null = null
      if (v.addCourse) {
        const course = await api.POST('/api/series/{id}/courses', {
          params: { path: { id: detail.id } },
          body: { number: null, siteId: toId(v.siteId), techniqueId: toId(v.techniqueId), machineId: toId(v.machineId), note: blank(v.courseNote) },
        })
        if (course.data) detail = course.data
        else {
          const mapped = mapProblem(course.error, course.response.status, 'course')
          courseFailure = mapped.form ?? Object.values(mapped.fields)[0] ?? 'Kurz se nepodařilo uložit.'
        }
      }

      qc.setQueryData(['series', 'detail', detail.id], detail)
      void qc.invalidateQueries({ queryKey: ['series'] })
      if (courseFailure) toast({ title: 'Série založena bez kurzu', description: courseFailure, tone: 'warn', duration: 10_000 })
      else toast({ title: 'Série založena', description: `${detail.code} · ${detail.patient.lastName} ${detail.patient.firstName}`, tone: 'ok' })
      await navigate({ to: '/series/$id', params: { id: String(detail.id) } })
    } catch {
      setFormError('Server neodpovídá. Zkuste to prosím znovu.')
    }
  }

  const options = <T extends { id: number; name: string; isActive: boolean }>(items: T[] | undefined): SelectOption[] =>
    (items ?? []).filter((x) => x.isActive).map((x) => ({ value: String(x.id), label: x.name }))
  const planningDays = lookups?.techniques.find((t) => String(t.id) === techniqueId)?.planningDays
  const lookupPlaceholder = lookups ? 'Vyberte' : 'Načítám…'

  const cancel = () => (canGoBack ? router.history.back() : void navigate({ to: '/' }))

  return (
    <div className="mx-auto w-full max-w-[760px]">
      <PageHeader title="Nová série" subtitle="Ruční založení série, když pacient nepřišel z CT importu." />
      <form
        noValidate
        aria-label="Nová série"
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault()
          void form.handleSubmit()
        }}
      >
        <Section id="new-series-patient" title="Pacient" description="Vyhledejte pacienta podle příjmení nebo rodného čísla, nebo založte nového.">
          <div className="flex flex-col gap-4">
            <form.Field name="mode">
              {(field) => (
                <SegmentedControl
                  label="Typ pacienta"
                  options={modeOptions}
                  value={field.state.value}
                  onValueChange={(v) => {
                    field.handleChange(v)
                    setFormError(null)
                  }}
                  className="self-start"
                />
              )}
            </form.Field>

            {mode === 'existing' ? (
              <form.Field name="patientId">
                {(field) => (
                  <FormField
                    label="Vyhledat pacienta"
                    error={errorFor('patientId', field.state.meta)}
                    description={selectedPatient ? `${seriesCount(selectedPatient.seriesCount)}, nová dostane další volné číslo.` : undefined}
                  >
                    <PatientPicker
                      selected={selectedPatient}
                      onBlur={field.handleBlur}
                      onSelect={(p) => {
                        setSelectedPatient(p)
                        field.handleChange(p ? String(p.id) : null)
                        clearServerError('patientId')
                      }}
                    />
                  </FormField>
                )}
              </form.Field>
            ) : (
              <div className="grid gap-4 md:grid-cols-2">
                <form.Field name="birthNumber">
                  {(field) => (
                    <FormField
                      label="Rodné číslo"
                      error={errorFor('birthNumber', field.state.meta)}
                      description={!errorFor('birthNumber', field.state.meta) ? 'S lomítkem i bez, např. 861115/6316.' : undefined}
                    >
                      <TextInput
                        required
                        inputMode="numeric"
                        autoComplete="off"
                        placeholder="RRMMDD/XXXX"
                        value={field.state.value}
                        onValueChange={(v) => {
                          field.handleChange(v)
                          clearServerError('birthNumber')
                        }}
                        onBlur={() => {
                          const digits = birthNumberDigits(field.state.value)
                          if (/^\d{9,10}$/.test(digits)) field.handleChange(formatBirthNumber(digits))
                          field.handleBlur()
                        }}
                        className="tabular-nums"
                      />
                    </FormField>
                  )}
                </form.Field>
                <FormField label="Datum narození" description="Odvozeno z rodného čísla.">
                  <DateField readOnly value={rc?.ok ? rc.birthDate : null} />
                </FormField>
                <form.Field name="lastName">
                  {(field) => (
                    <FormField label="Příjmení" error={errorFor('lastName', field.state.meta)}>
                      <TextInput
                        required
                        autoComplete="off"
                        value={field.state.value}
                        onValueChange={(v) => {
                          field.handleChange(v)
                          clearServerError('lastName')
                        }}
                        onBlur={field.handleBlur}
                      />
                    </FormField>
                  )}
                </form.Field>
                <form.Field name="firstName">
                  {(field) => (
                    <FormField label="Jméno" error={errorFor('firstName', field.state.meta)}>
                      <TextInput
                        required
                        autoComplete="off"
                        value={field.state.value}
                        onValueChange={(v) => {
                          field.handleChange(v)
                          clearServerError('firstName')
                        }}
                        onBlur={field.handleBlur}
                      />
                    </FormField>
                  )}
                </form.Field>
                {existing.data && (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-line bg-subtle px-4 py-3 md:col-span-2">
                    <p className="m-0 text-small text-ink">
                      Pacient s tímto rodným číslem už existuje: <span className="font-medium">{patientLabel(existing.data)}</span>,{' '}
                      {seriesCount(existing.data.seriesCount)}.
                    </p>
                    <Button variant="secondary" size="sm" icon={UserCheck} onClick={() => pickPatient(existing.data!)}>
                      Použít tohoto pacienta
                    </Button>
                  </div>
                )}
              </div>
            )}
          </div>
        </Section>

        <Section id="new-series-series" title="Série" description="Termíny kroků a datum R&V se dopočítají z těchto dat.">
          <div className="grid gap-4 md:grid-cols-2">
            <form.Field name="number">
              {(field) => (
                <FormField label="Číslo série" error={errorFor('number', field.state.meta)} description="Prázdné = další volné číslo.">
                  <TextInput
                    inputMode="numeric"
                    autoComplete="off"
                    placeholder="Automaticky"
                    value={field.state.value}
                    onValueChange={(v) => {
                      field.handleChange(v)
                      clearServerError('number')
                    }}
                    onBlur={field.handleBlur}
                    className="tabular-nums"
                  />
                </FormField>
              )}
            </form.Field>
            <form.Field name="ctSimulationDate">
              {(field) => (
                <FormField label="CT simulace" error={errorFor('ctSimulationDate', field.state.meta)}>
                  <DateField
                    value={field.state.value}
                    onValueChange={(v) => {
                      field.handleChange(v)
                      clearServerError('ctSimulationDate')
                    }}
                    onBlur={field.handleBlur}
                  />
                </FormField>
              )}
            </form.Field>
            <form.Field name="contouringDate">
              {(field) => (
                <FormField label="Konturace" error={errorFor('contouringDate', field.state.meta)}>
                  <DateField
                    value={field.state.value}
                    onValueChange={(v) => {
                      field.handleChange(v)
                      clearServerError('contouringDate')
                    }}
                    onBlur={field.handleBlur}
                  />
                </FormField>
              )}
            </form.Field>
            <form.Field name="startDate">
              {(field) => (
                <FormField label="Plánované zahájení" error={errorFor('startDate', field.state.meta)}>
                  <DateField
                    value={field.state.value}
                    onValueChange={(v) => {
                      field.handleChange(v)
                      clearServerError('startDate')
                    }}
                    onBlur={field.handleBlur}
                  />
                </FormField>
              )}
            </form.Field>
            <form.Field name="note">
              {(field) => (
                <FormField label="Poznámka" error={errorFor('note', field.state.meta)} className="md:col-span-2">
                  <TextArea
                    value={field.state.value}
                    onValueChange={(v) => {
                      field.handleChange(v)
                      clearServerError('note')
                    }}
                    onBlur={field.handleBlur}
                  />
                </FormField>
              )}
            </form.Field>
          </div>
        </Section>

        <Section id="new-series-course" title="První kurz" description="Nepovinné. Kurz jde přidat i později v detailu série.">
          <form.Field name="addCourse">
            {(field) => (
              <Field className="flex-row items-center gap-2.5">
                <Checkbox
                  checked={field.state.value}
                  onCheckedChange={(checked) => field.handleChange(checked === true)}
                  className={cn(
                    'grid size-[18px] shrink-0 cursor-pointer place-items-center rounded-sm border border-line-strong bg-surface text-on-strong',
                    'transition-[background-color,border-color] duration-150 ease-out outline-none hover:border-muted',
                    'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink data-checked:border-action data-checked:bg-action',
                  )}
                >
                  <CheckboxIndicator className="inline-flex">
                    <Check aria-hidden size={14} strokeWidth={3} />
                  </CheckboxIndicator>
                </Checkbox>
                <FieldLabel className="cursor-pointer">Založit i první kurz</FieldLabel>
              </Field>
            )}
          </form.Field>

          {addCourse && (
            <div className="mt-4 grid gap-4 md:grid-cols-2">
              <form.Field name="siteId">
                {(field) => (
                  <FormField label="Lokalita" error={errorFor('siteId', field.state.meta)}>
                    <Select
                      size="md"
                      options={options(lookups?.sites)}
                      placeholder={lookupPlaceholder}
                      value={field.state.value}
                      onValueChange={(v) => {
                        field.handleChange(v)
                        field.handleBlur()
                        clearServerError('siteId')
                      }}
                      className="w-full"
                    />
                  </FormField>
                )}
              </form.Field>
              <form.Field name="techniqueId">
                {(field) => (
                  <FormField
                    label="Technika"
                    error={errorFor('techniqueId', field.state.meta)}
                    description={planningDays != null ? `Plánování trvá ${planningDays} ${planningDays === 1 ? 'den' : planningDays < 5 ? 'dny' : 'dní'}.` : undefined}
                  >
                    <Select
                      size="md"
                      options={options(lookups?.techniques)}
                      placeholder={lookupPlaceholder}
                      value={field.state.value}
                      onValueChange={(v) => {
                        field.handleChange(v)
                        field.handleBlur()
                        clearServerError('techniqueId')
                      }}
                      className="w-full"
                    />
                  </FormField>
                )}
              </form.Field>
              <form.Field name="machineId">
                {(field) => (
                  <FormField label="Přístroj" error={errorFor('machineId', field.state.meta)}>
                    <Select
                      size="md"
                      options={options(lookups?.machines)}
                      placeholder={lookupPlaceholder}
                      value={field.state.value}
                      onValueChange={(v) => {
                        field.handleChange(v)
                        field.handleBlur()
                        clearServerError('machineId')
                      }}
                      className="w-full"
                    />
                  </FormField>
                )}
              </form.Field>
              <form.Field name="courseNote">
                {(field) => (
                  <FormField label="Poznámka ke kurzu" error={errorFor('courseNote', field.state.meta)}>
                    <TextInput
                      value={field.state.value}
                      onValueChange={(v) => {
                        field.handleChange(v)
                        clearServerError('courseNote')
                      }}
                      onBlur={field.handleBlur}
                    />
                  </FormField>
                )}
              </form.Field>
            </div>
          )}
        </Section>

        {formError && (
          <div role="alert" className="rounded-md border border-warn bg-warn-bg px-4 py-3 text-small text-ink">
            {formError}
          </div>
        )}

        <div className="flex flex-wrap justify-end gap-2 pb-6">
          <Button type="button" variant="secondary" onClick={cancel}>
            Zrušit
          </Button>
          <Button
            type="submit"
            pendingAnnouncement="Zakládám sérii"
            onClick={(e) => {
              e.preventDefault()
              return form.handleSubmit()
            }}
          >
            Založit sérii
          </Button>
        </div>
      </form>
    </div>
  )
}
