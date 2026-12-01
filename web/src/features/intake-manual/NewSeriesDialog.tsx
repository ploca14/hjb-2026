import { Accordion, AccordionHeader, AccordionItem, AccordionPanel, AccordionTrigger } from '@ui-sdk/react/accordion'
import { useForm, useStore } from '@tanstack/react-form'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate, useSearch } from '@tanstack/react-router'
import { AlertTriangle, ArrowLeft, ChevronDown, Plus, Trash2, UserCheck } from 'lucide-react'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { api, unwrap } from '../../app/api'
import { useHasPermission, useMe } from '../../app/auth'
import { P } from '../../app/permissions'
import { Button, buttonClass, focusRing, IconButton } from '../../components/ui/Button'
import { DatePickerField } from '../../components/ui/DatePicker'
import { ButtonLink } from '../../components/ui/ButtonLink'
import { Dialog, DialogClose, DialogContent, DialogTitle } from '../../components/ui/Dialog'
import { DateField, TextArea, TextInput } from '../../components/ui/Field'
import { easeOut } from '../../components/ui/motion'
import { Pill } from '../../components/ui/Pill'
import { SegmentedControl } from '../../components/ui/SegmentedControl'
import { Select, type SelectOption } from '../../components/ui/Select'
import { toast } from '../../components/ui/toast'
import { cn } from '../../lib/cn'
import { addWorkingDays, previousWorkingDay, todayIso } from '../../lib/workingDays'
import { formatDate, formatWeekdayDate } from '../../ui/format'
import { machineOptions, suggestionNote } from '../dashboard/forecast'
import { WithMachineLoad } from '../dashboard/WithMachineLoad'
import { useLookups } from '../series/queries'
import { birthNumberDigits, checkBirthNumber, formatBirthNumber } from './birthNumber'
import { patientLabel, seriesCount, type Patient } from './format'
import { FormField } from './FormField'
import { PatientBanner, type BannerPatient } from './PatientBanner'
import { PatientPicker } from './PatientPicker'
import { mapProblem, type SaveStage } from './problems'
import {
  blank,
  courseFilled,
  coursePath,
  emptyValues,
  initialValues,
  newCourse,
  newSeriesSchema,
  toId,
  type CourseValues,
  type FieldPath,
  type NewSeriesField,
  type NewSeriesValues,
  type PatientMode,
} from './schema'
import { SitePicker } from './SitePicker'
import {
  courseHasIssues,
  draftSummary,
  firstCourseWithIssue,
  flowSteps,
  STEPS,
  stepHasIssues,
  stepOf,
  validationIssues,
  type FieldErrors,
  type StepId,
} from './steps'
import { WizardStepper, type WizardStep } from './WizardStepper'

const modeOptions: SelectOption<PatientMode>[] = [
  { value: 'existing', label: 'Existující pacient' },
  { value: 'new', label: 'Nový pacient' },
]

// Switching the patient type, ticking „courses“ or adding an empty course loses nothing worth a „discard?“ question.
// Neither does the preselected CT date: fields count only when they differ from what the wizard opened with.
const draftFields = (Object.keys(emptyValues) as NewSeriesField[]).filter((k) => k !== 'mode' && k !== 'addCourse' && k !== 'courses')

const ORDER = STEPS.map((s) => s.id)

/** „Stažení dat“ is due one working day after CT (WorkflowService, CtSimulationPlusOneWorkingDay); konturace follows it. */
const contouringFromCt = (ct: string) => addWorkingDays(ct, 1)

// „do po 30. 11.“ already ends with the date's dot.
const sentence = (text: string) => (text.endsWith('.') ? text : `${text}.`)

// The machine of the user's last created series, offered for the next one. Per user, only in this browser.
const machineKey = (userId: number) => `rtcf.newSeries.machine.${userId}`
const readMachine = (userId: number | undefined) => {
  if (userId == null) return null
  try {
    return localStorage.getItem(machineKey(userId))
  } catch {
    return null
  }
}
const writeMachine = (userId: number | undefined, machineId: string | null) => {
  if (userId == null || !machineId) return
  try {
    localStorage.setItem(machineKey(userId), machineId)
  } catch {
    // Private mode or blocked storage: the next series simply starts without a machine.
  }
}

/** „Nová série“ for the page header: opens the dialog through the URL (?new=1), keeping the other params. */
export function NewSeriesButton() {
  const has = useHasPermission()
  if (!has(P.seriesEdit)) return null
  return (
    <ButtonLink variant="primary" icon={Plus} aria-haspopup="dialog" to="." search={(prev) => ({ ...prev, new: 1 })} replace>
      Nová série
    </ButtonLink>
  )
}

/** The new-series wizard in a dialog. Open while the URL has ?new=1, so links and the AI agent can open it. */
export function NewSeriesDialog() {
  const search = useSearch({ strict: false })
  const navigate = useNavigate()
  const has = useHasPermission()
  const open = search.new === 1 && has(P.seriesEdit)
  const [dirty, setDirty] = useState(false)
  const [asking, setAsking] = useState(false)

  const close = () => {
    setAsking(false)
    setDirty(false)
    void navigate({ to: '.', search: (prev) => ({ ...prev, new: undefined }), replace: true })
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next, details) => {
        if (next) return
        if (dirty) {
          details.cancel()
          setAsking(true)
        } else close()
      }}
      dismissible={!dirty}
      onDismissAttempt={() => setAsking(true)}
    >
      <DialogContent
        size="lg"
        initialFocus='input[role="combobox"]'
        className="flex h-[min(720px,calc(100dvh-2rem))] flex-col overflow-hidden p-0 motion-reduce:data-ending-style:scale-100 motion-reduce:data-starting-style:scale-100"
      >
        <NewSeriesForm
          onDirtyChange={setDirty}
          asking={asking}
          onKeepEditing={() => setAsking(false)}
          onDiscard={close}
          onCreated={async (id) => {
            setDirty(false)
            // Drop ?new=1 from this history entry first, so Back from the detail doesn't reopen the dialog.
            await navigate({ to: '.', search: (prev) => ({ ...prev, new: undefined }), replace: true })
            await navigate({ to: '/series/$id', params: { id: String(id) } })
          }}
        />
      </DialogContent>
    </Dialog>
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

function StepHeading({ id }: { id: StepId }) {
  const step = STEPS.find((s) => s.id === id)!
  const n = ORDER.indexOf(id) + 1
  return (
    <header className="mb-5">
      <h3 id={`new-series-step-${id}`} tabIndex={-1} data-step-heading="" className="m-0 text-h3 font-semibold text-ink outline-none">
        <span className="sr-only">Krok {n}: </span>
        {step.label}
      </h3>
      <p className="m-0 mt-0.5 text-small text-muted">{step.description}</p>
    </header>
  )
}

const plannedDays = (n: number) => `${n} ${n === 1 ? 'den' : n < 5 ? 'dny' : 'dní'}`

/** The course's picks for its collapsed row: „Prs · VMAT · LU3“. */
const courseLine = (c: CourseValues, lookups: Lookups | undefined) =>
  [nameOf(lookups?.sites, c.siteId), nameOf(lookups?.techniques, c.techniqueId), nameOf(lookups?.machines, c.machineId)].filter(Boolean).join(' · ')

function NewSeriesForm({
  onDirtyChange,
  asking,
  onKeepEditing,
  onDiscard,
  onCreated,
}: {
  onDirtyChange: (dirty: boolean) => void
  asking: boolean
  onKeepEditing: () => void
  onDiscard: () => void
  onCreated: (seriesId: number) => Promise<void>
}) {
  const qc = useQueryClient()
  const { data: lookups } = useLookups()
  const { data: me } = useMe()
  const [initial] = useState(initialValues)
  // Konturace set from „Použít“ moves with CT until the user picks or types a date of their own.
  const [contouringFollowsCt, setContouringFollowsCt] = useState(false)
  // Courses whose machine was filled in from the last series (key → machine id), for the „as last time“ note.
  const [rememberedMachine, setRememberedMachine] = useState<Record<string, string>>({})
  const reduceMotion = useReducedMotion()
  const [selectedPatient, setSelectedPatient] = useState<Patient | null>(null)
  const [serverErrors, setServerErrors] = useState<FieldErrors>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [step, setStep] = useState<StepId>('patient')
  const [direction, setDirection] = useState<1 | -1>(1)
  const [reached, setReached] = useState(0)
  const [attempted, setAttempted] = useState<ReadonlySet<StepId>>(new Set())
  const [focusRequest, setFocusRequest] = useState<{ target: 'heading' | 'invalid'; n: number } | null>(null)
  // Keys of the open course (one at a time) and of the course whose header should take focus (after add / remove).
  const [openCourses, setOpenCourses] = useState<string[]>(() => initial.courses.map((c) => c.key))
  const [focusCourse, setFocusCourse] = useState<{ key: string; n: number } | null>(null)
  const keepEditing = useRef<HTMLButtonElement>(null)
  const body = useRef<HTMLDivElement>(null)

  const form = useForm({
    defaultValues: initial,
    validators: { onChange: newSeriesSchema },
    onSubmit: ({ value }) => save(value),
  })

  const values = useStore(form.store, (s) => s.values)
  const { mode, addCourse, birthNumber, lastName, firstName, courses } = values
  const dirty = draftFields.some((k) => values[k] !== initial[k]) || courses.some(courseFilled)
  const issues = useMemo(() => validationIssues(values), [values])
  const flow = flowSteps()

  useEffect(() => onDirtyChange(dirty), [dirty, onDirtyChange])
  useEffect(() => {
    if (asking) keepEditing.current?.focus()
  }, [asking])

  useEffect(() => {
    if (!focusRequest) return
    const panel = body.current?.querySelector<HTMLElement>(`[data-step="${step}"]`)
    if (!panel) return
    if (focusRequest.target === 'invalid') {
      const invalid = panel.querySelector<HTMLElement>('[aria-invalid="true"]')
      if (invalid) return invalid.focus()
    }
    panel.querySelector<HTMLElement>('[data-step-heading]')?.focus({ preventScroll: true })
  }, [focusRequest, step])

  useEffect(() => {
    if (focusCourse) body.current?.querySelector<HTMLElement>(`[data-course-trigger="${focusCourse.key}"]`)?.focus()
  }, [focusCourse])

  const rc = birthNumber.trim() ? checkBirthNumber(birthNumber) : null
  const existing = useExistingPatient(mode === 'new' && rc?.ok ? rc.digits : null)

  const bannerPatient: BannerPatient | null =
    mode === 'existing'
      ? selectedPatient
      : rc?.ok
        ? { lastName, firstName, birthNumber: rc.digits }
        : null

  const errorFor = (name: FieldPath, meta: { isBlurred: boolean }) =>
    serverErrors[name] ?? (meta.isBlurred || attempted.has(stepOf(name)) ? issues[name] : undefined)

  const clearServerError = (name: FieldPath) =>
    setServerErrors((prev) => {
      if (!(name in prev)) return prev
      const next = { ...prev }
      delete next[name]
      return next
    })

  /** Opens the first course with an error, so its fields (and the error) are on screen. */
  const revealCourse = (errors: FieldErrors) => {
    const i = firstCourseWithIssue(errors)
    if (i != null && courses[i]) setOpenCourses([courses[i].key])
  }

  const show = (target: StepId, focus: 'heading' | 'invalid', errors?: FieldErrors) => {
    const to = ORDER.indexOf(target)
    setDirection(to >= ORDER.indexOf(step) ? 1 : -1)
    setStep(target)
    // Coming back to Kurz after „Přeskočit“ means the courses are wanted again.
    if (target === 'course') form.setFieldValue('addCourse', true)
    setReached((r) => Math.max(r, to))
    if (target === 'course' && errors) revealCourse(errors)
    if (body.current) body.current.scrollTop = 0
    setFocusRequest((prev) => ({ target: focus, n: (prev?.n ?? 0) + 1 }))
  }

  const markAttempted = (steps: StepId[]) => setAttempted((prev) => new Set([...prev, ...steps]))

  /** Forward moves check every step on the way; the first one with a problem opens with its errors shown. */
  const go = (target: StepId) => {
    const from = ORDER.indexOf(step)
    const to = ORDER.indexOf(target)
    if (to > from) {
      const blocked = flow.find((s) => ORDER.indexOf(s) >= from && ORDER.indexOf(s) < to && stepHasIssues(s, issues))
      if (blocked) {
        markAttempted([blocked])
        if (blocked !== step) return show(blocked, 'invalid', issues)
        if (blocked === 'course') revealCourse(issues)
        return setFocusRequest((prev) => ({ target: 'invalid', n: (prev?.n ?? 0) + 1 }))
      }
    }
    show(target, 'heading')
  }

  const at = flow.indexOf(step)
  const isLast = step === 'summary'
  const next = () => go(flow[Math.min(at + 1, flow.length - 1)])
  const back = () => at > 0 && go(flow[at - 1])

  /** „Přeskočit“ on the Kurz step: no courses, straight to Souhrn. The filled-in courses stay for coming back. */
  const skipCourses = () => {
    form.setFieldValue('addCourse', false)
    show('summary', 'heading')
  }

  const submit = () => {
    const blocked = flow.find((s) => stepHasIssues(s, issues))
    if (blocked) {
      markAttempted(flow)
      return show(blocked, 'invalid', issues)
    }
    return form.handleSubmit()
  }

  const addAnotherCourse = () => {
    const course = newCourse()
    form.pushFieldValue('courses', course)
    setOpenCourses([course.key])
    setFocusCourse((prev) => ({ key: course.key, n: (prev?.n ?? 0) + 1 }))
  }

  const removeCourse = (i: number) => {
    const removed = courses[i].key
    const neighbour = (courses[i - 1] ?? courses[i + 1]).key
    void form.removeFieldValue('courses', i)
    // Server errors are kept by index; after a removal they would point at the wrong course.
    setServerErrors((prev) => Object.fromEntries(Object.entries(prev).filter(([k]) => !k.startsWith('courses.'))))
    setOpenCourses((open) => (open.includes(removed) ? [neighbour] : open))
    setFocusCourse((prev) => ({ key: neighbour, n: (prev?.n ?? 0) + 1 }))
  }

  /** A course's first lokalita or technika, with no machine yet: fill in the machine of the user's last series, once. */
  const offerMachine = (i: number) => {
    const c = form.getFieldValue('courses')[i]
    if (!c || c.machineId || c.key in rememberedMachine) return
    const id = readMachine(me?.id)
    if (!id || !lookups?.machines.some((m) => String(m.id) === id && m.isActive)) return
    form.setFieldValue(`courses[${i}].machineId`, id)
    setRememberedMachine((prev) => ({ ...prev, [c.key]: id }))
  }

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
    const first = Object.keys(mapped.fields)[0] as FieldPath | undefined
    if (first) show(stepOf(first), 'invalid', mapped.fields)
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

      // Courses go one by one, in order, so they get their numbers in the order shown. The first failure stops
      // the rest (a later one would take its number); the series and the courses before it stay saved.
      let detail = series.data
      let courseFailure: { title: string; description: string } | null = null
      const planned = v.addCourse ? v.courses : []
      for (const [i, c] of planned.entries()) {
        const course = await api.POST('/api/series/{id}/courses', {
          params: { path: { id: detail.id } },
          body: { number: null, siteId: toId(c.siteId), techniqueId: toId(c.techniqueId), machineId: toId(c.machineId), note: blank(c.note) },
        })
        if (course.data) {
          detail = course.data
          continue
        }
        const mapped = mapProblem(course.error, course.response.status, { course: i })
        const reason = mapped.form ?? Object.values(mapped.fields)[0] ?? 'Kurz se nepodařilo uložit.'
        const n = i + 1
        const total = planned.length
        const skipped = total - n
        courseFailure =
          total === 1
            ? { title: 'Série založena bez kurzu', description: reason }
            : {
                title: `Série založena, kurz ${n} se neuložil`,
                description: `${reason} ${
                  skipped === 0
                    ? 'Doplňte ho v detailu série.'
                    : skipped === 1
                      ? `Kurz ${total} se proto také neuložil. Doplňte je v detailu série.`
                      : `Kurzy ${n + 1}–${total} se proto také neuložily. Doplňte je v detailu série.`
                }`,
              }
        break
      }

      writeMachine(me?.id, planned.findLast((c) => c.machineId)?.machineId ?? null)
      qc.setQueryData(['series', 'detail', detail.id], detail)
      void qc.invalidateQueries({ queryKey: ['series'] })
      if (courseFailure) toast({ ...courseFailure, tone: 'warn', duration: 10_000 })
      else toast({ title: 'Série založena', description: `${detail.code} · ${detail.patient.lastName} ${detail.patient.firstName}`, tone: 'ok' })
      await onCreated(detail.id)
    } catch {
      setFormError('Server neodpovídá. Zkuste to prosím znovu.')
    }
  }

  const options = <T extends { id: number; name: string; isActive: boolean }>(items: T[] | undefined): SelectOption[] =>
    (items ?? []).filter((x) => x.isActive).map((x) => ({ value: String(x.id), label: x.name }))
  const planningDaysOf = (techniqueId: string | null) => lookups?.techniques.find((t) => String(t.id) === techniqueId)?.planningDays
  const lookupPlaceholder = lookups ? 'Vyberte' : 'Načítám…'

  const stepError = (s: StepId) => stepHasIssues(s, serverErrors) || (attempted.has(s) && stepHasIssues(s, issues))
  // What a collapsed course row may show: server errors always, checks once the step was attempted.
  const courseErrors: FieldErrors = { ...(attempted.has('course') ? issues : {}), ...serverErrors }
  const here = ORDER.indexOf(step)
  const stepperSteps: WizardStep[] = STEPS.map((s, i) => {
    const skipped = s.id === 'course' && !addCourse && here > i
    const current = i === here
    return {
      id: s.id,
      label: s.label,
      current,
      state: skipped ? 'skipped' : stepError(s.id) ? 'error' : current ? 'current' : i < here || i < reached ? 'done' : 'next',
      clickable: !current && i <= Math.max(reached, here),
      note: s.id === 'course' && !skipped ? 'nepovinný' : undefined,
    }
  })

  const slide = reduceMotion ? 0 : 24
  const draft = draftSummary(values)

  const panels: Record<StepId, ReactNode> = {
    patient: (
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
                description={
                  selectedPatient
                    ? `${seriesCount(selectedPatient.seriesCount)}, nová dostane další volné číslo.`
                    : 'Např. Horáková nebo 545120/0123. Hledá se během psaní.'
                }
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
          <div className="grid gap-4 sm:grid-cols-2">
            <form.Field name="birthNumber">
              {(field) => (
                <FormField label="Rodné číslo" error={errorFor('birthNumber', field.state.meta)} description="S lomítkem i bez, např. 861115/6312.">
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
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-line bg-subtle px-4 py-3 sm:col-span-2">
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
    ),

    series: (
      <div className="grid gap-4 sm:grid-cols-2">
        <form.Field name="number">
          {(field) => (
            <FormField
              label="Číslo série"
              error={errorFor('number', field.state.meta)}
              description="Prázdné = další volné číslo."
              hint="Série se číslují C1, C2…; vyšší číslo je normální, když první kurz byl C1.2. Obsazené číslo nejde."
            >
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
            <FormField
              label="CT simulace"
              error={errorFor('ctSimulationDate', field.state.meta)}
              description={
                field.state.value && field.state.value === initial.ctSimulationDate
                  ? field.state.value === todayIso()
                    ? 'Předvyplněno dnešním datem.'
                    : 'Předvyplněno posledním pracovním dnem.'
                  : undefined
              }
            >
              <DatePickerField
                label="CT simulace"
                value={field.state.value}
                onValueChange={(v) => {
                  field.handleChange(v)
                  clearServerError('ctSimulationDate')
                  if (v && contouringFollowsCt) form.setFieldValue('contouringDate', contouringFromCt(v))
                }}
                onBlur={field.handleBlur}
              />
            </FormField>
          )}
        </form.Field>
        <form.Field name="contouringDate">
          {(field) => {
            const ct = values.ctSimulationDate
            const suggestion = ct ? contouringFromCt(ct) : null
            return (
              <FormField
                label="Konturace"
                error={errorFor('contouringDate', field.state.meta)}
                hint="Termín, do kdy lékař zakreslí cílové objemy. Nevyplněná konturace se v přehledu zvýrazní."
                description={
                  contouringFollowsCt ? (
                    'Pracovní den po CT, kdy mají být stažená data. Posune se s CT.'
                  ) : !field.state.value && suggestion ? (
                    <span className="flex items-center justify-between gap-2">
                      <span>{sentence(`Data mají být stažená do ${formatWeekdayDate(suggestion)}`)}</span>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        aria-label={`Použít ${formatWeekdayDate(suggestion)} jako konturaci`}
                        className="-my-1 h-6 rounded-[6px] px-1.5 text-caption"
                        onClick={() => {
                          field.handleChange(suggestion)
                          setContouringFollowsCt(true)
                          clearServerError('contouringDate')
                        }}
                      >
                        Použít
                      </Button>
                    </span>
                  ) : undefined
                }
              >
                <DatePickerField
                  label="Konturace"
                  value={field.state.value}
                  onValueChange={(v) => {
                    field.handleChange(v)
                    setContouringFollowsCt(false)
                    clearServerError('contouringDate')
                  }}
                  onBlur={field.handleBlur}
                  min={ct}
                  month={suggestion}
                />
              </FormField>
            )
          }}
        </form.Field>
        <form.Field name="startDate">
          {(field) => {
            const floor = values.contouringDate ?? values.ctSimulationDate
            return (
              <FormField
                label="Plánované zahájení"
                error={errorFor('startDate', field.state.meta)}
                hint="Z něj se počítá R&V (OVS), pracovní den předem, a filtr Méně než 3 dny."
                description={field.state.value ? sentence(`R&V (OVS) ${formatWeekdayDate(previousWorkingDay(field.state.value))}`) : undefined}
              >
                <DatePickerField
                  label="Plánované zahájení"
                  value={field.state.value}
                  onValueChange={(v) => {
                    field.handleChange(v)
                    clearServerError('startDate')
                  }}
                  onBlur={field.handleBlur}
                  min={floor}
                  month={floor}
                />
              </FormField>
            )
          }}
        </form.Field>
        <form.Field name="note">
          {(field) => (
            <FormField label="Poznámka" error={errorFor('note', field.state.meta)} className="sm:col-span-2">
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
    ),

    course: (
      <div className="flex flex-col items-start gap-3">
        <Accordion
          aria-label="Kurzy"
          value={openCourses}
          onValueChange={(next) => setOpenCourses(next)}
          className="w-full rounded-lg border border-line bg-surface"
        >
          {courses.map((c, i) => {
            const n = i + 1
            const open = openCourses.includes(c.key)
            const rowError = courseHasIssues(i, courseErrors)
              ? Object.entries(courseErrors).find(([k]) => k.startsWith(`courses.${i}.`))?.[1]
              : undefined
            const line = courseLine(c, lookups)
            const days = planningDaysOf(c.techniqueId)
            return (
              <AccordionItem key={c.key} value={c.key} className="border-t border-line first:border-t-0">
                {/* 6px around the 40px row: the row's 10px corners sit concentric in the list's 16px ones. */}
                <div className="flex items-center gap-1 p-1.5">
                  <AccordionHeader render={<h4 />} className="m-0 min-w-0 flex-1">
                    <AccordionTrigger
                      data-course-trigger={c.key}
                      className={cn(
                        'group/course flex h-10 w-full min-w-0 cursor-pointer items-center gap-2 rounded-md px-2.5 text-left text-body',
                        'transition-colors duration-150 ease-out hover:bg-subtle motion-reduce:transition-none',
                        focusRing,
                      )}
                    >
                      <span className="shrink-0 font-semibold text-ink">Kurz {n}</span>
                      {!open &&
                        (rowError ? (
                          <span className="min-w-0 truncate font-normal text-warn">{rowError}</span>
                        ) : (
                          <span className={cn('min-w-0 truncate font-normal', line ? 'text-ink-2' : 'text-muted')}>{line || 'Nevyplněno'}</span>
                        ))}
                      <ChevronDown
                        aria-hidden
                        size={18}
                        className="ml-auto shrink-0 text-muted transition-[rotate] duration-200 ease-out group-data-open/course:rotate-180 motion-reduce:transition-none"
                      />
                    </AccordionTrigger>
                  </AccordionHeader>
                  {courses.length > 1 && (
                    <IconButton type="button" icon={Trash2} aria-label={`Odebrat kurz ${n}`} onClick={() => removeCourse(i)} />
                  )}
                </div>
                <AccordionPanel className="h-(--accordion-panel-height) overflow-hidden transition-[height] duration-200 ease-out data-ending-style:h-0 data-starting-style:h-0 motion-reduce:transition-none">
                  <div className="px-4 pt-2.5 pb-4">
                    <form.Field name={`courses[${i}].siteId`}>
                      {(siteField) => (
                        <SitePicker
                          sites={lookups?.sites}
                          value={siteField.state.value}
                          onChange={(v) => {
                            siteField.handleChange(v)
                            if (v) offerMachine(i)
                            if (v) siteField.handleBlur()
                            clearServerError(coursePath(i, 'siteId'))
                          }}
                          error={errorFor(coursePath(i, 'siteId'), siteField.state.meta)}
                          placeholder={lookupPlaceholder}
                          otherSiteIds={courses.filter((o) => o.key !== c.key).map((o) => o.siteId)}
                        >
                          <form.Field name={`courses[${i}].techniqueId`}>
                            {(field) => (
                              <FormField
                                label="Technika"
                                error={errorFor(coursePath(i, 'techniqueId'), field.state.meta)}
                                hint="Určuje počet pracovních dní na plánování a jestli je potřeba ověření (QA)."
                                description={days != null ? `Plánování trvá ${plannedDays(days)}.` : undefined}
                              >
                                <Select
                                  size="md"
                                  options={options(lookups?.techniques)}
                                  placeholder={lookupPlaceholder}
                                  value={field.state.value}
                                  onValueChange={(v) => {
                                    field.handleChange(v)
                                    field.handleBlur()
                                    clearServerError(coursePath(i, 'techniqueId'))
                                    if (v) offerMachine(i)
                                  }}
                                  className="w-full"
                                />
                              </FormField>
                            )}
                          </form.Field>
                          <WithMachineLoad startDate={values.startDate} ctSimulationDate={values.ctSimulationDate} techniqueId={c.techniqueId}>
                            {(machineLoad) => (
                              <form.Field name={`courses[${i}].machineId`}>
                                {(field) => (
                                  <FormField
                                    label="Přístroj"
                                    error={errorFor(coursePath(i, 'machineId'), field.state.meta)}
                                    hint="Procento u přístroje je odhad jeho strojového času v % směny po dobu kurzu včetně tohoto pacienta. Doporučený je nejméně vytížený přístroj ve skupině zaměnitelných přístrojů; „náročný den“ = v den zahájení víc nových pacientů, než přístroj zvládne."
                                    description={
                                      field.state.value && field.state.value === rememberedMachine[c.key]
                                        ? 'Jako ve vaší minulé sérii.'
                                        : suggestionNote(machineLoad, c.machineId)
                                    }
                                  >
                                    <Select
                                      size="md"
                                      options={machineOptions(lookups?.machines, machineLoad)}
                                      placeholder={lookupPlaceholder}
                                      value={field.state.value}
                                      onValueChange={(v) => {
                                        field.handleChange(v)
                                        field.handleBlur()
                                        clearServerError(coursePath(i, 'machineId'))
                                      }}
                                      className="w-full"
                                    />
                                  </FormField>
                                )}
                              </form.Field>
                            )}
                          </WithMachineLoad>
                          <form.Field name={`courses[${i}].note`}>
                            {(field) => (
                              <FormField label="Poznámka ke kurzu" error={errorFor(coursePath(i, 'note'), field.state.meta)} className="sm:col-span-2">
                                <TextInput
                                  value={field.state.value}
                                  onValueChange={(v) => {
                                    field.handleChange(v)
                                    clearServerError(coursePath(i, 'note'))
                                  }}
                                  onBlur={field.handleBlur}
                                />
                              </FormField>
                            )}
                          </form.Field>
                        </SitePicker>
                      )}
                    </form.Field>
                  </div>
                </AccordionPanel>
              </AccordionItem>
            )
          })}
        </Accordion>
        <Button type="button" variant="secondary" size="sm" icon={Plus} onClick={addAnotherCourse}>
          Přidat další kurz
        </Button>
      </div>
    ),

    summary: (
      <Summary
        values={values}
        patient={selectedPatient}
        birthDate={rc?.ok ? rc.birthDate : null}
        lookups={lookups}
        onEdit={go}
      />
    ),
  }

  return (
    <form
      noValidate
      aria-label="Nová série"
      className="flex min-h-0 flex-1 flex-col"
      onSubmit={(e) => {
        e.preventDefault()
        // Enter (or „Další“) only ever moves forward. Creating the series takes an explicit click on „Založit sérii“.
        if (!isLast) next()
      }}
    >
      <header className="border-b border-line px-6 pt-[18px] pr-14 pb-4">
        <DialogTitle>Nová série</DialogTitle>
        <p className="m-0 mt-0.5 text-small text-muted">Ruční založení, když pacient nepřišel z CT importu.</p>
        <div className="mt-4">
          <WizardStepper steps={stepperSteps} onSelect={(id) => go(id as StepId)} label="Kroky založení série" />
        </div>
      </header>

      {/* Not on the patient step: there the picker already shows who is chosen, and a banner appearing above it would push
          the search field and the result down under the pointer. From the next step on it slides open. */}
      <AnimatePresence initial={false}>
        {bannerPatient && step !== 'patient' && (
          <motion.div
            key="banner"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: reduceMotion ? 0 : 0.25, ease: easeOut }}
            className="shrink-0 overflow-hidden"
          >
            <PatientBanner
              patient={bannerPatient}
              badge={
                mode === 'new' ? (
                  <Pill tone="info">Nový pacient</Pill>
                ) : selectedPatient ? (
                  <Pill tone="outline">Existující · {seriesCount(selectedPatient.seriesCount)}</Pill>
                ) : null
              }
            />
          </motion.div>
        )}
      </AnimatePresence>

      <div ref={body} className="relative min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain px-6 py-5 [scrollbar-gutter:stable]">
        <AnimatePresence initial={false} mode="popLayout" custom={direction}>
          <motion.section
            key={step}
            data-step={step}
            aria-labelledby={`new-series-step-${step}`}
            custom={direction}
            variants={{
              enter: (d: number) => ({ x: d * slide, opacity: 0 }),
              center: { x: 0, opacity: 1 },
              exit: (d: number) => ({ x: d * -slide, opacity: 0 }),
            }}
            initial="enter"
            animate="center"
            exit="exit"
            transition={{ duration: 0.18, ease: easeOut }}
          >
            <StepHeading id={step} />
            {panels[step]}
          </motion.section>
        </AnimatePresence>

        {formError && (
          <div role="alert" className="mt-5 rounded-md border border-warn bg-warn-bg px-4 py-3 text-small text-ink">
            {formError}
          </div>
        )}
      </div>

      <footer
        className={cn(
          'flex min-h-[72px] shrink-0 flex-wrap items-center gap-2 border-t px-6 py-3 transition-[background-color,border-color] duration-150 ease-out',
          asking ? 'border-caution bg-caution-bg' : 'border-line bg-surface',
        )}
      >
        {asking ? (
          <div role="alert" className="flex w-full flex-wrap items-center justify-end gap-x-4 gap-y-2 transition-opacity duration-150 ease-out starting:opacity-0">
            <AlertTriangle aria-hidden size={20} className="shrink-0 text-ink" />
            <div className="mr-auto min-w-0">
              <p className="m-0 text-body font-semibold text-ink">Zahodit rozepsanou sérii?</p>
              {draft && <p className="m-0 text-small text-ink-2">Vyplněné údaje ({draft}) se neuloží.</p>}
            </div>
            <div className="flex gap-2">
              <Button ref={keepEditing} type="button" variant="secondary" onClick={onKeepEditing}>
                Pokračovat v úpravách
              </Button>
              <Button type="button" onClick={onDiscard}>
                Zahodit
              </Button>
            </div>
          </div>
        ) : (
          <>
            <DialogClose className={buttonClass({ variant: 'ghost' })}>Zrušit</DialogClose>
            <span className="mr-auto" />
            {at > 0 && (
              <Button type="button" variant="secondary" icon={ArrowLeft} onClick={back}>
                Zpět
              </Button>
            )}
            {/* Distinct keys: if React reused one <button> for both, a click on „Další“ in the last step before Souhrn
                would turn it into the create button mid-click and the browser would submit (it created series unasked). */}
            {step === 'course' && (
              <Button key="skip" type="button" variant="ghost" onClick={skipCourses}>
                Přeskočit
              </Button>
            )}
            {isLast ? (
              <Button key="create" type="button" pendingAnnouncement="Zakládám sérii" onClick={submit} data-agent-confirm="Založí novou sérii (a pacienta, je-li nový) se zadanými kurzy.">
                Založit sérii
              </Button>
            ) : (
              // agent-confirm-ok: „Další“ only moves to the next step of the wizard; „Založit sérii“ saves
              <Button key="next" type="submit">
                Další
              </Button>
            )}
          </>
        )}
      </footer>
    </form>
  )
}

type Lookups = NonNullable<ReturnType<typeof useLookups>['data']>

const nameOf = (items: { id: number; name: string }[] | undefined, id: string | null) => (id ? items?.find((x) => String(x.id) === id)?.name : undefined)

const none = <span className="text-muted">Nezadáno</span>

function SummaryBlock({ title, onEdit, children }: { title: string; onEdit: () => void; children: ReactNode }) {
  return (
    <section aria-label={title} className="border-t border-line py-3.5 first:border-t-0 first:pt-0">
      <div className="mb-1.5 flex items-center justify-between gap-3">
        <h4 className="m-0 text-body font-semibold text-ink">{title}</h4>
        <Button variant="ghost" size="sm" onClick={onEdit} aria-label={`Upravit: ${title}`}>
          Upravit
        </Button>
      </div>
      {children}
    </section>
  )
}

function Rows({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="m-0 grid gap-x-6 gap-y-2.5 sm:grid-cols-3">
      {rows.map(([label, value]) => (
        <div key={label} className="flex min-w-0 flex-col gap-0.5">
          <dt className="text-caption text-muted">{label}</dt>
          <dd className="m-0 min-w-0 text-body break-words text-ink tabular-nums">{value}</dd>
        </div>
      ))}
    </dl>
  )
}

function Summary({
  values: v,
  patient,
  birthDate,
  lookups,
  onEdit,
}: {
  values: NewSeriesValues
  patient: Patient | null
  birthDate: string | null
  lookups: Lookups | undefined
  onEdit: (step: StepId) => void
}) {
  const date = (iso: string | null) => (iso ? formatDate(iso) : none)

  return (
    <div>
      <SummaryBlock title="Pacient" onEdit={() => onEdit('patient')}>
        {v.mode === 'existing' ? (
          <Rows
            rows={[
              ['Pacient', patient ? `${patient.lastName} ${patient.firstName}` : none],
              ['Rodné číslo', patient ? formatBirthNumber(patient.birthNumber) : none],
              ['Stav', patient ? `Existující, ${seriesCount(patient.seriesCount)}` : none],
            ]}
          />
        ) : (
          <Rows
            rows={[
              ['Pacient', `${v.lastName.trim()} ${v.firstName.trim()}`.trim() || none],
              ['Rodné číslo', v.birthNumber.trim() ? formatBirthNumber(birthNumberDigits(v.birthNumber)) : none],
              ['Datum narození', date(birthDate)],
              ['Stav', 'Nový pacient, založí se spolu se sérií'],
            ]}
          />
        )}
      </SummaryBlock>
      <SummaryBlock title="Série" onEdit={() => onEdit('series')}>
        <Rows
          rows={[
            ['Číslo série', v.number.trim() || 'Automaticky, další volné'],
            ['CT simulace', date(v.ctSimulationDate)],
            ['Konturace', date(v.contouringDate)],
            ['Plánované zahájení', date(v.startDate)],
            ['R&V (OVS)', v.startDate ? formatDate(previousWorkingDay(v.startDate)) : none],
            ['Poznámka', v.note.trim() || none],
          ]}
        />
      </SummaryBlock>
      <SummaryBlock title={v.addCourse && v.courses.length > 1 ? 'Kurzy' : 'Kurz'} onEdit={() => onEdit('course')}>
        {v.addCourse ? (
          <div className="flex flex-col gap-3.5">
            {v.courses.map((c, i) => {
              const technique = nameOf(lookups?.techniques, c.techniqueId)
              const days = lookups?.techniques.find((t) => String(t.id) === c.techniqueId)?.planningDays
              return (
                <div key={c.key} className="flex flex-col gap-1.5">
                  {v.courses.length > 1 && <h5 className="m-0 text-small font-medium text-ink-2">Kurz {i + 1}</h5>}
                  <Rows
                    rows={[
                      ['Lokalita', nameOf(lookups?.sites, c.siteId) ?? none],
                      ['Technika', technique ? (days != null ? `${technique}, plánování ${plannedDays(days)}` : technique) : none],
                      ['Přístroj', nameOf(lookups?.machines, c.machineId) ?? none],
                      ...(c.note.trim() ? [['Poznámka', c.note.trim()] as [string, ReactNode]] : []),
                    ]}
                  />
                </div>
              )
            })}
          </div>
        ) : (
          <p className="m-0 text-body text-muted">Nezakládají se. Kurzy jdou přidat i později v detailu série.</p>
        )}
      </SummaryBlock>
    </div>
  )
}
