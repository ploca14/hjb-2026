import { Check, TriangleAlert } from 'lucide-react'
import { useRef, useState, type ReactNode } from 'react'
import { api, ApiError, unwrap } from '../../../app/api'
import { useMe } from '../../../app/auth'
import { appToday } from '../../../lib/appToday'
import { cn } from '../../../lib/cn'
import { Button, buttonClass } from '../../../components/ui/Button'
import { ButtonLink } from '../../../components/ui/ButtonLink'
import { DatePickerField } from '../../../components/ui/DatePicker'
import { DialogClose, DialogDescription, DialogFooter, DialogTitle } from '../../../components/ui/Dialog'
import { Field, FieldDescription, FieldError, FieldLabel } from '../../../components/ui/Field'
import { Select } from '../../../components/ui/Select'
import { stepDoneText } from '../../../components/detail/stepState'
import { toast } from '../../../components/ui/toast'
import { errorText } from '../../../ui/errors'
import { formatBirthNumber, formatDateShort, formatDateTime } from '../../../ui/format'
import { NO_HANDOVER, startsSoonDays, useHandoverDefault } from '../handover'
import {
  reopenSteps,
  useCompleteStep,
  useSetCourseTechnique,
  useLookups,
  useSeriesChanged,
  useSeriesDetail,
  useUpdateSeries,
  type SeriesDetail,
  type WorkflowStep,
} from '../queries'
import { completeRefusal } from '../steps'
import {
  contouringDateError,
  czWorkDays,
  nextStepOf,
  planningDue,
  planningTightness,
  qaOutlook,
  startWhen,
  type Step,
} from './model'

const NONE = NO_HANDOVER
const DATE_REASON = 'Zakresleno při dokončení Konturace'
const UNDO_REASON = 'Vráceno hned po dokončení'
const TECH_REASON = 'Technika doplněna při dokončení Plánování'
const UNDO_MS = 15_000

export type CompletionPanelProps = {
  seriesId: number
  step: WorkflowStep
  /** Start on this step (a Verification course); else the first open step of the type the scope allows. */
  stepId?: number
  /** `mine`: only my open steps (Moje úkoly); `any`: every open step of the type (the detail page). */
  scope: 'mine' | 'any'
  /** `dialog` renders the dialog's title and footer, so the parent must be a Dialog. */
  variant: 'inline' | 'dialog'
  /** Zrušit / Zavřít. */
  onCancel: () => void
  /** Everything this panel was opened for is done. */
  onDone: () => void
}

type Phase =
  | { kind: 'edit' }
  | { kind: 'saving' }
  /** Nothing was saved (network, 500, role refused). The typed values stay. */
  | { kind: 'error'; text: string; savedTech?: string[] }
  /** Somebody else completed or reopened the step meanwhile (409): `fresh` is what the series looks like now. */
  | { kind: 'conflict'; fresh: SeriesDetail; kept: string | null; savedTech?: string[] }
  /** The step is done and handed over, only the Zakreslení date failed to save. Retry saves just the date. */
  | { kind: 'dateFailed'; text: string; date: string; who: string | null }

/**
 * „Dokončit krok“: the one place a step is finished (Moje úkoly, series detail). Asks only what the step type needs,
 * pre-fills it, says what the series becomes, warns when the hand-over leaves nobody on a series that starts soon,
 * and keeps what was typed when the save fails or somebody else was first.
 */
export function CompletionPanel(props: CompletionPanelProps) {
  const { data: me } = useMe()
  const detail = useSeriesDetail(props.seriesId)
  const [activeId, setActiveId] = useState<number | undefined>(props.stepId)
  // While a post-completion state (date failed) is on screen the step is no longer open: keep showing it.
  const [held, setHold] = useState<Step | null>(null)

  const s = detail.data
  const allOpen = s?.steps.filter((x) => x.step === props.step && x.status === 'Open') ?? []
  const open = allOpen.filter((x) => props.scope === 'any' || x.assigneeUserId === me?.id)
  const resolved = open.find((x) => x.id === activeId) ?? open[0] ?? null
  const st = held ?? resolved

  if (detail.error) return <p className="m-0 text-body text-warn">{errorText(detail.error)}</p>
  if (!s || !me) return <p className="m-0 text-body text-muted">Načítám…</p>
  if (!st)
    return (
      <Shell {...props} title="Dokončit krok" s={s}>
        <p className="m-0 text-body text-ink-2">Krok už není otevřený nebo ho mezitím převzal někdo jiný.</p>
        <Actions {...props} primary={null} />
      </Shell>
    )
  return (
    <Body
      key={st.id}
      {...props}
      s={s}
      st={st}
      remaining={open.filter((x) => x.id !== st.id)}
      others={allOpen.filter((x) => x.id !== st.id && !open.some((o) => o.id === x.id))}
      onHold={setHold}
      onNext={(id) => setActiveId(id)}
    />
  )
}

function Body({
  s,
  st,
  remaining,
  others,
  onHold,
  onNext,
  ...props
}: CompletionPanelProps & {
  s: SeriesDetail
  st: Step
  /** More open steps of this type that this panel completes next (mine in Moje úkoly, all on the detail). */
  remaining: Step[]
  /** Open steps of this type held by somebody else: the next step opens only after them, so no hand-over yet. */
  others: Step[]
  onHold: (hold: Step | null) => void; onNext: (stepId: number) => void }) {
  const { data: me } = useMe()
  const { data: lookups } = useLookups()
  const complete = useCompleteStep()
  const update = useUpdateSeries()
  const changed = useSeriesChanged()
  const today = appToday()

  const contouring = st.step === 'Contouring'
  const label = st.displayName
  const course = st.courseCode ? ` · kurz ${st.courseCode}` : ''
  const lastOfStage = remaining.length === 0 && others.length === 0
  const waiting = remaining.length === 0 && others.length > 0
  const upcoming = nextStepOf(s, st)
  const setTechnique = useSetCourseTechnique()
  const storedTech = useRef<string[]>([])
  const planning = st.step === 'Planning'
  // Courses without a technique: Plánování can say it here, which decides whether QA is needed at all.
  // Frozen at open: a course stays in the form after its technique was saved, so a failed retry still shows it.
  const [lacking] = useState(() => (planning ? s.courses.filter((c) => c.isActive && c.techniqueId == null) : []))

  const [phase, setPhase] = useState<Phase>({ kind: 'edit' })
  const [picked, setPicked] = useState<string | null>(null)
  const [techRaw, setTech] = useState<Record<number, number | null>>(() => Object.fromEntries(lacking.map((c) => [c.id, null] as const)))
  const outlook = qaOutlook(s, lookups?.techniques, techRaw)
  const next = lastOfStage ? nextStepOf(s, st, planning && outlook.skip) : undefined
  const people = next ? (lookups?.users.filter((u) => u.roleName === next.responsibleRole) ?? []) : []
  const { suggested, remember } = useHandoverDefault(next, people)
  const [date, setDate] = useState<string | null>(() => (s.contouringDate && s.contouringDate <= today ? s.contouringDate : today))
  // Nobody to choose from: the hand-over is a plain „nikomu“, nothing to decide.
  const assignee: string | null = !next ? null : (picked ?? suggested ?? (people.length === 0 && lookups ? NONE : null))
  const target = assignee && assignee !== NONE ? Number(assignee) : null
  const targetName = target ? people.find((u) => u.id === target)?.displayName : undefined

  const refusal = completeRefusal(me, st.responsibleRole, label)
  const dateError = contouring ? contouringDateError(s, date, today) : null
  const tight = contouring && !dateError ? planningTightness(s, lookups?.techniques, date) : null
  const nobody = !!next && (assignee === NONE || assignee === null)
  const soon = nobody ? startsSoonDays(s) : null
  const rvSoon = nobody && !!s.recordAndVerifyDate && s.recordAndVerifyDate <= appPlusOne(today) && s.recordAndVerifyDate >= today
  const nextLate = nobody && !!next?.dueDate && next.dueDate < today
  const unowned = soon !== null || nextLate || (rvSoon && (next?.step === 'RecordAndVerify' || next?.step === 'Verification'))
  const warnings = [
    unowned && next && `${soon !== null && s.daysToStart != null ? `Zahájení ${startWhen(s.daysToStart)}. ` : ''}${next.displayName} zatím nemá řešitele.`,
    rvSoon && `Zadání do R&V (OVS) ${s.recordAndVerifyDate === today ? 'je dnes' : 'je zítra'}.`,
    tight && `Plánování potřebuje ${czWorkDays(tight.needed)}, do R&V (OVS) zbývá ${tight.left === 0 ? '0 dní' : czWorkDays(tight.left)}.`,
  ].filter((w): w is string => typeof w === 'string')

  const kept = next && targetName ? `${next.displayName.toLocaleLowerCase('cs-CZ')}: ${targetName}` : null
  const nextDue = next ? (next.step === 'Planning' ? planningDue(s, lookups?.techniques, date) : next.dueDate) : null
  const qaNote = !planning
    ? ''
    : outlook.skip
      ? `QA se přeskočí, technika ${outlook.names.join(', ')} ho nevyžaduje → `
      : outlook.unknown.length > 0
        ? 'QA zatím nelze určit (chybí technika) → '
        : ''
  const heldBy = others.map((x) => `${x.courseCode ?? ''}${x.assigneeName ? ` (${x.assigneeName})` : ''}`.trim()).join(', ')
  const consequence = waiting
    ? `${upcoming?.displayName ?? 'Další krok'} se otevře po ověření: ${heldBy}`
    : next
    ? `${qaNote}${next.displayName} → ${targetName ?? 'bez řešitele'}${nextDue ? `, termín ${formatDateShort(nextDue)}` : ''}`
    : remaining.length > 0
      ? `Zbývá ${label}: ${remaining.map((x) => x.courseCode).join(', ')}`
      : 'Série je po tomto kroku dokončena.'
  const facts = [s.startDate && `Zahájení ${formatDateShort(s.startDate)}`, s.recordAndVerifyDate && `OVS ${formatDateShort(s.recordAndVerifyDate)}`].filter(Boolean).join(' · ')

  const needsDate = contouring && !!date && date !== s.contouringDate
  const ready = !!lookups && !refusal && !dateError && (!next || assignee !== null)
  const primary = planning && outlook.unknown.length > 0 ? 'Dokončit i tak' : assignee === NONE && warnings.length > 0 ? 'Dokončit bez řešitele' : 'Dokončit'

  const saveDate = (base: SeriesDetail, value: string) =>
    update.mutateAsync({
      id: base.id,
      // PUT clears what it does not get: always the current values of the series, only the date changes.
      body: { ctSimulationDate: base.ctSimulationDate, contouringDate: value, startDate: base.startDate, note: base.note, reason: DATE_REASON, version: base.version },
    })

  const finish = (after: SeriesDetail, previousDate: string | null, saved: boolean) => {
    remember(assignee ?? NONE)
    // What the server did, not what this panel expected: the step that opened and who has it.
    const opened = after.steps.filter((x) => x.status === 'Open' && x.order > st.order).sort((a, b) => a.order - b.order)[0]
    const due = opened?.step === 'Planning' ? nextDue : opened?.dueDate
    const text = opened
      ? opened.assigneeName
        ? `${opened.displayName}: ${opened.assigneeName}${due ? `, termín ${formatDateShort(due)}` : ''}`
        : `${opened.displayName} nemá řešitele`
      : remaining.length > 0 || others.length > 0
        ? `Čeká se na další kurzy (${[...remaining, ...others].map((x) => x.courseCode).join(', ')})`
        : undefined
    const stepId = st.id
    toast({
      title: stepDoneText[st.step],
      description: `Série ${s.code}${course}.${text ? ` ${text}` : ''}`,
      tone: 'ok',
      duration: UNDO_MS,
      action: {
        label: 'Zpět',
        onAction: async () => {
          let reopened = false
          try {
            await reopenSteps([stepId], UNDO_REASON)
            reopened = true
            if (saved) {
              const fresh = await unwrap(api.GET('/api/series/{id}', { params: { path: { id: s.id } } }))
              await unwrap(
                api.PUT('/api/series/{id}', {
                  params: { path: { id: s.id } },
                  body: { ctSimulationDate: fresh.ctSimulationDate, contouringDate: previousDate, startDate: fresh.startDate, note: fresh.note, reason: UNDO_REASON, version: fresh.version },
                }),
              )
            }
            changed()
            toast({ title: 'Vráceno', description: `Krok ${label} je znovu otevřený.`, tone: 'ok' })
          } catch (e) {
            changed()
            toast(
              reopened
                ? { title: 'Krok je znovu otevřený', description: `Datum zakreslení se ale nepodařilo vrátit (${errorText(e)}).`, tone: 'warn' }
                : { title: 'Krok se nepodařilo vrátit', description: errorText(e), tone: 'warn' },
            )
          }
        },
      },
    })
    onHold(null)
    if (remaining.length > 0) onNext(remaining[0]!.id)
    else props.onDone()
  }

  const submit = async () => {
    setPhase({ kind: 'saving' })
    // The cache moves on as soon as the step is saved: keep this step on screen until the outcome is shown.
    onHold(st)
    let after: SeriesDetail
    // Courses whose technique is already stored (also from an earlier attempt): a later failure must say so, a retry skips them.
    const saved = storedTech.current
    try {
      // The techniques first: they decide whether QA is needed when the step is completed.
      for (const [id, techniqueId] of Object.entries(techRaw)) {
        const c = lacking.find((x) => x.id === Number(id))
        if (!c || techniqueId === null || saved.includes(c.code)) continue
        await setTechnique.mutateAsync({ seriesId: s.id, courseId: c.id, techniqueId, reason: TECH_REASON })
        saved.push(c.code)
      }
      after = await complete.mutateAsync({ stepId: st.id, nextAssigneeUserId: lastOfStage ? target : null })
    } catch (e) {
      // 409 is the step's state check (StepNotOpen …). A ConcurrencyConflict on the technique save is a different thing:
      // the course changed meanwhile, the step is untouched, and a retry re-reads the course.
      if (e instanceof ApiError && e.status === 409 && !e.isConflict) {
        const fresh = await unwrap(api.GET('/api/series/{id}', { params: { path: { id: s.id } } })).catch(() => null)
        if (fresh) {
          changed(fresh)
          if (fresh.steps.find((x) => x.id === st.id)?.status !== 'Open') {
            const done = fresh.steps.find((x) => x.id === st.id)
            toast({
              title: 'Krok už není otevřený',
              description: `${s.code}: ${done?.completedByName ? `${label}: dokončeno, ${done.completedByName}` : `${label} mezitím změnil někdo jiný`}. Nic z vašeho zadání se neuložilo.`,
              tone: 'warn',
              duration: 20_000,
            })
            return setPhase({ kind: 'conflict', fresh, kept, savedTech: saved })
          }
        }
      }
      onHold(null)
      return setPhase({ kind: 'error', text: errorText(e), savedTech: saved })
    }
    if (needsDate) {
      try {
        await saveDate(after, date!)
      } catch (e) {
        remember(assignee ?? NONE)
        // The panel can be gone by now (the detail moves on to the next step): the failure has to outlive it.
        raiseDateToast(date!)
        return setPhase({ kind: 'dateFailed', text: errorText(e), date: date!, who: targetName ?? null })
      }
    }
    finish(after, s.contouringDate, needsDate)
  }

  /** Saves just the date on the series as it is now (never the stale copy); the toast and the panel share it. */
  const saveDateFresh = async (value: string) => {
    const fresh = await unwrap(api.GET('/api/series/{id}', { params: { path: { id: s.id } } }))
    await saveDate(fresh, value)
    toast({ title: 'Datum zakreslení uloženo', description: `${s.code} · ${formatDateShort(value)}`, tone: 'ok' })
  }
  const dateToast = useRef<string | null>(null)
  function raiseDateToast(value: string) {
    dateToast.current = toast({
      title: 'Datum zakreslení se neuložilo',
      description: `${label} je hotová, ale datum ${formatDateShort(value)} se u série ${s.code} neuložilo.`,
      tone: 'warn',
      duration: Infinity,
      action: {
        label: 'Zkusit znovu uložit datum',
        onAction: () =>
          saveDateFresh(value).then(
            () => {
              onHold(null)
              props.onDone()
            },
            (e) => toast({ title: 'Datum se stále nepodařilo uložit', description: errorText(e), tone: 'warn' }),
          ),
      },
    })
  }

  const retryDate = async (value: string, phaseWho: string | null) => {
    setPhase({ kind: 'saving' })
    try {
      await saveDateFresh(value)
      if (dateToast.current) toast.dismiss(dateToast.current)
      onHold(null)
      props.onDone()
    } catch (e) {
      setPhase({ kind: 'dateFailed', text: errorText(e), date: value, who: phaseWho })
    }
  }

  const overwriteDate = async () => {
    setPhase({ kind: 'saving' })
    try {
      const fresh = await unwrap(api.GET('/api/series/{id}', { params: { path: { id: s.id } } }))
      await saveDate(fresh, date!)
      toast({ title: 'Datum zakreslení přepsáno', description: `${s.code} · ${formatDateShort(date)}`, tone: 'ok' })
      onHold(null)
      props.onDone()
    } catch (e) {
      setPhase({ kind: 'error', text: errorText(e) })
    }
  }

  const title = `Dokončit ${label}${course}`
  const saving = phase.kind === 'saving'

  if (phase.kind === 'dateFailed')
    return (
      <Shell {...props} title={title} s={s}>
        <Notice tone="warn" icon>
          <span>
            Krok je dokončen{phase.who ? ` a ${phase.who} ho dostal` : ''}, ale datum zakreslení se neuložilo ({phase.text}).
          </span>
        </Notice>
        <Actions
          {...props}
          cancelLabel="Zavřít"
          primary={{ label: 'Zkusit znovu uložit datum', onClick: () => retryDate(phase.date, phase.who), disabled: saving, agent: `Znovu uloží datum zakreslení ${formatDateShort(phase.date)} u série ${s.code}.` }}
        />
      </Shell>
    )

  if (phase.kind === 'conflict') {
    const fresh = phase.fresh
    const done = fresh.steps.find((x) => x.id === st.id)
    const now = fresh.currentStep ? fresh.steps.find((x) => x.step === fresh.currentStep && x.status === 'Open') : undefined
    const differs = contouring && !!date && date !== fresh.contouringDate
    return (
      <Shell {...props} title={title} s={s}>
        <Notice tone="warn" icon>
          <span>
            Krok už není otevřený.{' '}
            {done?.status === 'Done' && (done.completedByName || done.completedAt)
              ? `${label}: dokončeno${done.completedByName ? `, ${done.completedByName}` : ''}${done.completedAt ? `, ${formatDateTime(done.completedAt)}` : ''}.`
              : 'Někdo ho mezitím změnil.'}
            {now && ` Série je nyní u kroku ${now.displayName}${now.assigneeName ? `: ${now.assigneeName}` : ' bez řešitele'}.`}
          </span>
        </Notice>
        <p className="m-0 text-small text-muted">
          Vaše zadání zůstalo zachováno:{contouring && date ? ` zakresleno ${formatDateShort(date)}` : ''}
          {phase.kept ? ` · dál ${phase.kept}` : ''}
          {phase.savedTech?.length ? ` · technika kurzu ${phase.savedTech.join(', ')} se uložila` : ''}
        </p>
        <Actions
          {...props}
          cancelLabel="Zavřít"
          primary={differs ? { label: 'Přepsat datum', onClick: overwriteDate, disabled: saving, agent: `Přepíše datum zakreslení série ${s.code} na ${formatDateShort(date)} (teď ${formatDateShort(fresh.contouringDate)}).` } : null}
          extra={
            props.variant === 'inline' ? null : (
              <ButtonLink variant="secondary" to="/series/$id" params={{ id: String(s.id) }} onClick={props.onCancel}>
                Otevřít sérii
              </ButtonLink>
            )
          }
        />
      </Shell>
    )
  }

  const nextLabel = contouring ? 'Dál plánuje' : next ? `Předat krok ${next.displayName}` : ''
  return (
    <Shell {...props} title={title} s={s}>
      {refusal && <p className="m-0 text-body text-warn">{refusal}</p>}

      {contouring && (
        <Field invalid={!!dateError}>
          <FieldLabel>Zakresleno dne</FieldLabel>
          <div className="flex items-center gap-3">
            <div className="w-56">
              <DatePickerField label="Zakresleno dne" value={date} onValueChange={setDate} min={s.ctSimulationDate} month={date ?? today} />
            </div>
            {date === today && <span className="text-small text-muted">dnes</span>}
          </div>
          {dateError ? <FieldError>{dateError}</FieldError> : !s.contouringDate && <FieldDescription>Z data se spočítá termín plánování.</FieldDescription>}
        </Field>
      )}

      {lacking.length > 0 && (
        // One calm question (most kurzy have no technique yet), picker inline; never a second alert box.
        <div className="flex flex-col gap-3 rounded-md bg-info-bg px-4 py-3">
          {outlook.unknown.length > 0 && (
            <p className="m-0 text-small text-ink-2">
              Vyberte techniku kurzu {outlook.unknown.map((c) => c.code).join(', ')} – podle ní se pozná, zda je potřeba QA. Nevíte-li, krok můžete dokončit i tak a techniku doplnit později.
            </p>
          )}
          {lacking.map((c) => (
            <Field key={c.id}>
              <FieldLabel>Technika pro {c.code}</FieldLabel>
              <Select
                options={(lookups?.techniques ?? [])
                  .filter((t) => t.isActive)
                  .map((t) => ({ value: String(t.id), label: t.name, detail: t.requiresVerification ? 'vyžaduje QA' : 'bez QA' }))}
                value={techRaw[c.id] != null ? String(techRaw[c.id]) : null}
                placeholder="– nezadáno –"
                onValueChange={(v) => setTech((t) => ({ ...t, [c.id]: v ? Number(v) : null }))}
                size="md"
                className="w-full"
              />
            </Field>
          ))}
        </div>
      )}

      {next && people.length > 0 && (
        <Field>
          <FieldLabel>{nextLabel}</FieldLabel>
          <Select
            options={[{ value: NONE, label: 'Nikomu (vyřeším později)' }, ...people.map((u) => ({ value: String(u.id), label: u.displayName }))]}
            value={assignee}
            placeholder="– vyberte –"
            onValueChange={(v) => setPicked(v ?? NONE)}
            size="md"
            className="w-full"
          />
          {suggested !== null && picked === null && <FieldDescription>Předvyplněno podle plánu nebo posledního předání, můžete změnit.</FieldDescription>}
        </Field>
      )}
      {remaining.length > 0 && (
        <Notice tone="info">
          <span>
            Po tomto kurzu zbývá {label}: {remaining.map((x) => x.courseCode).join(', ')}. Další krok se otevře, až budou všechny kurzy hotové.
          </span>
        </Notice>
      )}

      {waiting && (
        <Notice tone="info">
          <span>
            {upcoming?.displayName ?? 'Další krok'} se otevře, až bude hotové i {label} u kurzu {heldBy}. Teď se předání nenabízí.
          </span>
        </Notice>
      )}

      {warnings.length > 0 && (
        <Notice tone="warn" icon>
          <span className="flex flex-col gap-0.5">
            {warnings.map((w) => (
              <span key={w}>{w}</span>
            ))}
          </span>
        </Notice>
      )}

      <div className="rounded-md bg-subtle px-3 py-2 text-small text-ink-2">
        <p className="m-0">
          <span className="font-medium text-ink">Po uložení:</span> {consequence}
        </p>
        {facts && <p className="m-0 text-muted">{facts}</p>}
      </div>

      {phase.kind === 'error' && (
        <Notice tone="warn" icon>
          <span>
            {phase.savedTech?.length
              ? `Technika kurzu ${phase.savedTech.join(', ')} je už uložená, ale krok se nepodařilo dokončit (${phase.text}). Zadání máte zachované, zkuste znovu.`
              : `Nepodařilo se uložit (${phase.text}). Nic se nezměnilo, zadání máte zachované.`}
          </span>
        </Notice>
      )}

      <Actions
        {...props}
        // The button stays disabled until the hand-over is decided (spec AC3), so the reason sits right next to it.
        hint={phase.kind === 'edit' && next && people.length > 0 && assignee === null ? `Vyberte, komu předat ${next.displayName}, nebo „Nikomu“.` : undefined}
        primary={{
          label: phase.kind === 'error' ? 'Zkusit znovu' : primary,
          onClick: submit,
          disabled: !ready || saving,
          agent: `Dokončí krok ${label}${course} u ${s.patient.lastName} ${s.patient.firstName} (série ${s.code})${
            contouring && date ? `, zakresleno ${formatDateShort(date)}` : ''
          }${Object.entries(techRaw).some(([, v]) => v !== null) ? `, doplní techniku (${outlook.names.join(', ')})` : ''}${next ? (target ? ` a předá krok ${next.displayName}: ${targetName}` : ` a nechá krok ${next.displayName} bez řešitele${warnings.length ? ` (${warnings[0]!.replace(/\.$/, '')})` : ''}`) : ''}.`,
        }}
      />
    </Shell>
  )
}

const appPlusOne = (iso: string) => {
  const d = new Date(`${iso}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + 1)
  return d.toISOString().slice(0, 10)
}

function Notice({ tone, icon, children }: { tone: 'warn' | 'info'; icon?: boolean; children: ReactNode }) {
  return (
    <p className={cn('m-0 flex items-start gap-2.5 rounded-md px-3 py-2.5 text-small', tone === 'warn' ? 'bg-warn-bg text-warn' : 'bg-info-bg text-ink-2')} role={tone === 'warn' ? 'status' : undefined}>
      {icon && <TriangleAlert aria-hidden size={16} className="mt-px shrink-0" />}
      {children}
    </p>
  )
}

/** The frame: a dialog's title/description or an inline box with a heading. */
function Shell({ variant, title, s, children }: CompletionPanelProps & { title: string; s: SeriesDetail; children: ReactNode }) {
  const who = `${s.patient.lastName} ${s.patient.firstName} · ${formatBirthNumber(s.patient.birthNumber)} · série ${s.code}`
  if (variant === 'dialog')
    return (
      <form onSubmit={(e) => e.preventDefault()} className="flex flex-col">
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>{who}</DialogDescription>
        <div className="mt-5 flex flex-col gap-4">{children}</div>
      </form>
    )
  return (
    <form onSubmit={(e) => e.preventDefault()} className="mb-4 flex flex-col gap-4 rounded-md border border-line bg-surface px-5 py-4 text-body">
      <h3 className="m-0 text-h3 font-semibold text-ink">{title}</h3>
      {children}
    </form>
  )
}

type PrimaryAction = { label: string; onClick: () => void; disabled?: boolean; agent: string }

/** The footer: Zrušit and the one button that saves, marked for the AI assistant's approval card. */
function Actions({
  variant,
  onCancel,
  primary,
  cancelLabel = 'Zrušit',
  extra,
  hint,
}: Pick<CompletionPanelProps, 'variant' | 'onCancel'> & { primary: PrimaryAction | null; cancelLabel?: string; extra?: ReactNode; hint?: string }) {
  const buttons = (
    <>
      {hint && (
        <p aria-live="polite" className="m-0 mr-auto min-w-0 flex-1 basis-48 text-small text-muted">
          {hint}
        </p>
      )}
      {extra}
      {variant === 'dialog' ? (
        <DialogClose className={buttonClass({ variant: 'secondary' })}>{cancelLabel}</DialogClose>
      ) : (
        <Button type="button" variant="ghost" onClick={onCancel}>
          {cancelLabel}
        </Button>
      )}
      {primary && (
        <Button type="submit" icon={Check} disabled={primary.disabled} onClick={primary.onClick} pendingAnnouncement="Ukládám" data-agent-confirm={primary.agent}>
          {primary.label}
        </Button>
      )}
    </>
  )
  return variant === 'dialog' ? <DialogFooter>{buttons}</DialogFooter> : <div className="flex flex-wrap items-center justify-end gap-2">{buttons}</div>
}

