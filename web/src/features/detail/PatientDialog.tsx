import { useForm, useStore } from '@tanstack/react-form'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { PencilLine } from 'lucide-react'
import { useState } from 'react'
import { z } from 'zod'
import { api, ApiError, unwrap, type Schemas } from '../../app/api'
import { useHasPermission } from '../../app/auth'
import { P } from '../../app/permissions'
import { Button, buttonClass } from '../../components/ui/Button'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '../../components/ui/Dialog'
import { Field, FieldDescription, FieldError, FieldLabel, TextInput } from '../../components/ui/Field'
import { toast } from '../../components/ui/toast'
import { Tooltip } from '../../components/ui/Tooltip'
import { cn } from '../../lib/cn'
import { errorText } from '../../ui/errors'
import { birthNumberDigits, formatBirthNumber } from '../intake-manual/birthNumber'
import type { SeriesDetail } from '../series/queries'
import { EditConflict } from './EditConflict'

type Patient = SeriesDetail['patient']
type Values = { lastName: string; firstName: string; reason: string }
type FieldName = keyof Values

// The database keeps 100 characters per name; the API doesn't check the length itself.
const name = (missing: string) => z.string().trim().min(1, missing).max(100, 'Nejvýše 100 znaků.')
const schema = z.object({ lastName: name('Zadejte příjmení.'), firstName: name('Zadejte jméno.'), reason: z.string() })

/** A refused save with what the API said: the DomainException code or ASP.NET's per-field errors. */
class PatientSaveError extends ApiError {
  errors?: Record<string, string[]>
  constructor(status: number, problem: unknown, statusText: string) {
    const p = (problem && typeof problem === 'object' ? problem : {}) as { title?: string; detail?: string; errors?: Record<string, string[]> }
    super(status, p.title ?? statusText, p.detail, problem)
    this.errors = p.errors
  }
}

const FIELDS: Record<string, FieldName> = { lastname: 'lastName', firstname: 'firstName', reason: 'reason' }

/** Server errors on the fields where they belong, the rest for the whole form. */
function mapError(e: unknown): { fields: Partial<Record<FieldName, string>>; form: string | null } {
  const fields: Partial<Record<FieldName, string>> = {}
  if (!(e instanceof ApiError)) return { fields, form: 'Server neodpovídá. Zkuste to prosím znovu.' }
  if (!(e instanceof PatientSaveError) || !e.errors) return { fields, form: errorText(e) }
  const rest: string[] = []
  for (const [key, messages] of Object.entries(e.errors)) {
    const field = FIELDS[key.replace(/^\$\./, '').replace(/^req\./i, '').toLowerCase()]
    if (field) fields[field] = messages[0]
    else rest.push(...messages)
  }
  return { fields, form: rest.length ? rest.join(' ') : Object.keys(fields).length ? null : errorText(e) }
}

/** PUT /api/patients/{id}; the new name then shows everywhere: detail, lists, my work, the patient's series. */
function useUpdatePatient(seriesId: number) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, body }: { id: number; body: Schemas['UpdatePatientRequest'] }) => {
      const res = await api.PUT('/api/patients/{id}', { params: { path: { id } }, body })
      if (!res.response.ok || !res.data) throw new PatientSaveError(res.response.status, res.error, res.response.statusText)
      return res.data
    },
    onSuccess: (p) => {
      qc.setQueryData<SeriesDetail>(['series', 'detail', seriesId], (old) =>
        old ? { ...old, patient: { ...old.patient, lastName: p.lastName, firstName: p.firstName, version: p.version } } : old,
      )
      void qc.invalidateQueries({ queryKey: ['series'] })
      void qc.invalidateQueries({ queryKey: ['patients'] })
      void qc.invalidateQueries({ queryKey: ['history'] })
    },
  })
}

const firstMessage = (errors: unknown[]) => {
  const e = errors[0]
  return typeof e === 'string' ? e : e && typeof e === 'object' && 'message' in e ? String(e.message) : undefined
}

/** The pencil next to the patient's name in the series header; only for those who may edit series. */
export function EditPatient({ s }: { s: SeriesDetail }) {
  const has = useHasPermission()
  return has(P.seriesEdit) ? <EditPatientDialog s={s} /> : null
}

function EditPatientDialog({ s }: { s: SeriesDetail }) {
  const [open, setOpen] = useState(false)
  // A fresh form on every opening, so it starts from the name the page shows now.
  const [session, setSession] = useState(0)
  const update = useUpdatePatient(s.id)

  return (
    <>
      <Tooltip
        interactive
        aria-label="Upravit pacienta"
        content="Upravit jméno pacienta"
        onClick={() => {
          update.reset()
          setSession((n) => n + 1)
          setOpen(true)
        }}
        className={cn(buttonClass({ variant: 'ghost', size: 'sm' }), 'w-8 px-0 text-muted hover:text-ink')}
      >
        <PencilLine aria-hidden size={16} />
      </Tooltip>
      <Dialog open={open} onOpenChange={(next) => (next || !update.isPending) && setOpen(next)}>
        <DialogContent size="sm" initialFocus="[data-initial-focus]">
          <DialogTitle>Upravit pacienta</DialogTitle>
          <DialogDescription>Jméno platí pro všechny série pacienta.</DialogDescription>
          <PatientForm key={session} patient={s.patient} update={update} onDone={() => setOpen(false)} />
        </DialogContent>
      </Dialog>
    </>
  )
}

function PatientForm({
  patient,
  update,
  onDone,
}: {
  patient: Patient
  update: ReturnType<typeof useUpdatePatient>
  onDone: () => void
}) {
  const [serverErrors, setServerErrors] = useState<Partial<Record<FieldName, string>>>({})
  const [formError, setFormError] = useState<string | null>(null)
  // The patient as of the opening (names and `version`); the form is fresh per opening, so this is never read live from props.
  const [snap, setSnap] = useState({ lastName: patient.lastName, firstName: patient.firstName, version: patient.version })
  const [conflict, setConflict] = useState<ApiError | null>(null)
  const [busy, setBusy] = useState(false)
  const form = useForm({
    defaultValues: { lastName: patient.lastName, firstName: patient.firstName, reason: '' } as Values,
    validators: { onChange: schema, onSubmit: schema },
    onSubmit: async ({ value }) => {
      setServerErrors({})
      setFormError(null)
      const lastName = value.lastName.trim()
      const firstName = value.firstName.trim()
      setConflict(null)
      try {
        await update.mutateAsync({ id: patient.id, body: { lastName, firstName, reason: value.reason.trim() || null, version: snap.version } })
        toast({ title: 'Pacient upraven', description: `${lastName} ${firstName}`, tone: 'ok' })
        onDone()
      } catch (e) {
        if (e instanceof ApiError && e.isConflict) return setConflict(e)
        const mapped = mapError(e)
        setServerErrors(mapped.fields)
        setFormError(mapped.form)
      }
    },
  })
  const values = useStore(form.store, (st) => st.values)
  const attempted = useStore(form.store, (st) => st.submissionAttempts > 0)
  const lastName = values.lastName.trim()
  const firstName = values.firstName.trim()
  const dirty = lastName !== snap.lastName || firstName !== snap.firstName
  const digits = birthNumberDigits(patient.birthNumber)

  /** The patient as it is now, with what to show for each name: the colleague's value unless the person typed their own. */
  const readFresh = async () => {
    const fresh = await unwrap(api.GET('/api/patients/{id}', { params: { path: { id: patient.id } } }))
    const merged = {
      lastName: lastName !== snap.lastName ? lastName : fresh.lastName,
      firstName: firstName !== snap.firstName ? firstName : fresh.firstName,
    }
    return { fresh, merged }
  }

  // „Načíst znovu“: untouched names follow the colleague's save, the typed ones stay; the next save carries the fresh version.
  const reload = async () => {
    setBusy(true)
    try {
      const { fresh, merged } = await readFresh()
      form.setFieldValue('lastName', merged.lastName)
      form.setFieldValue('firstName', merged.firstName)
      setSnap({ lastName: fresh.lastName, firstName: fresh.firstName, version: fresh.version })
      setConflict(null)
    } catch (e) {
      setFormError(errorText(e))
    } finally {
      setBusy(false)
    }
  }

  // „Přesto uložit“: the same merge, sent at once with the fresh version.
  const overwrite = async () => {
    setBusy(true)
    try {
      const { fresh, merged } = await readFresh()
      try {
        await update.mutateAsync({ id: patient.id, body: { ...merged, reason: values.reason.trim() || null, version: fresh.version } })
        toast({ title: 'Pacient upraven', description: `${merged.lastName} ${merged.firstName}`, tone: 'ok' })
        onDone()
      } catch (e) {
        form.setFieldValue('lastName', merged.lastName)
        form.setFieldValue('firstName', merged.firstName)
        setSnap({ lastName: fresh.lastName, firstName: fresh.firstName, version: fresh.version })
        if (e instanceof ApiError && e.isConflict) setConflict(e)
        else setFormError(mapError(e).form)
      }
    } catch (e) {
      setFormError(errorText(e))
    } finally {
      setBusy(false)
    }
  }

  const errorOf = (name: FieldName, meta: { isBlurred: boolean; errors: unknown[] }) =>
    serverErrors[name] ?? (meta.isBlurred || attempted ? firstMessage(meta.errors) : undefined)
  const clearServerError = (name: FieldName) =>
    setServerErrors((prev) => {
      if (!(name in prev)) return prev
      const next = { ...prev }
      delete next[name]
      return next
    })

  const nameField = (fieldName: 'lastName' | 'firstName', label: string, first?: boolean) => (
    <form.Field name={fieldName}>
      {(field) => {
        const error = errorOf(fieldName, field.state.meta)
        return (
          <Field invalid={!!error}>
            <FieldLabel>{label}</FieldLabel>
            <TextInput
              required
              data-initial-focus={first || undefined}
              autoComplete="off"
              value={field.state.value}
              onValueChange={(v) => {
                field.handleChange(String(v))
                clearServerError(fieldName)
              }}
              onBlur={field.handleBlur}
            />
            {error && <FieldError match>{error}</FieldError>}
          </Field>
        )
      }}
    </form.Field>
  )

  return (
    <form onSubmit={(e) => e.preventDefault()} className="mt-5 flex flex-col gap-4">
      <Field>
        <FieldLabel>Rodné číslo</FieldLabel>
        <TextInput readOnly value={formatBirthNumber(digits)} className="tabular-nums" />
        <FieldDescription>Rodné číslo pacienta nejde změnit.</FieldDescription>
      </Field>
      {nameField('lastName', 'Příjmení', true)}
      {nameField('firstName', 'Jméno')}
      <form.Field name="reason">
        {(field) => (
          <Field invalid={!!serverErrors.reason}>
            <FieldLabel>Důvod změny (nepovinné)</FieldLabel>
            <TextInput
              autoComplete="off"
              placeholder="např. překlep, sňatek"
              value={field.state.value}
              onValueChange={(v) => {
                field.handleChange(String(v))
                clearServerError('reason')
              }}
              onBlur={field.handleBlur}
            />
            {serverErrors.reason && <FieldError match>{serverErrors.reason}</FieldError>}
          </Field>
        )}
      </form.Field>
      {formError && (
        <div role="alert" className="rounded-md border border-warn bg-warn-bg px-4 py-3 text-small text-ink">
          {formError}
        </div>
      )}
      {conflict && (
        <EditConflict
          error={conflict}
          busy={busy || update.isPending}
          onReload={reload}
          onOverwrite={overwrite}
          overwriteConfirm={`Uloží pacienta ${patient.lastName} ${patient.firstName} i přesto, že ho mezitím změnil ${conflict.changedBy ?? 'někdo jiný'}.`}
        />
      )}
      <DialogFooter className="mt-2">
        <DialogClose className={buttonClass({ variant: 'secondary' })} disabled={update.isPending}>
          Zrušit
        </DialogClose>
        <Button
          type="submit"
          disabled={!dirty || update.isPending || busy || conflict !== null}
          onClick={() => form.handleSubmit()}
          data-agent-confirm={`Přejmenuje pacienta ${patient.lastName} ${patient.firstName} na ${lastName} ${firstName}.`}
        >
          Uložit
        </Button>
      </DialogFooter>
    </form>
  )
}
